#!/usr/bin/env python3
"""Search Mainzer Ingrossaturbücher regests by phrase and import the results."""
from __future__ import annotations

import argparse
import fcntl
import hashlib
import html
import json
import math
import re
import sys
import time
from http.cookiejar import CookieJar
from pathlib import Path
from urllib.parse import urlencode, urljoin
from urllib.request import HTTPCookieProcessor, Request, build_opener

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts/archive_search'))
from search_results import ResultsStore, search_delay
from search_retry import retry_get, retry_http_500
sys.path.insert(0, str(ROOT / 'scripts/archive_records'))
import archive_record_ingrossaturbuecher as ig
from archive_record_storage import (citation_contains, compatible_dates, has_url, read_document,
                                    same_record_citation, stored_document_paths, values)

FORM_URL = ig.BASE_URL + 'index.php?id=210'
CACHE = ROOT / '.cache/archive_search/ingrossaturbuecher'
PAGE_SIZE = 100
PREFIX = 'tx_hisodat_search'


def form_request(form_page, query):
    """Return the action URL and fields of the expert search for an exact phrase."""
    form = re.search(r'<form\b[^>]*name="expertsearch"[^>]*action="([^"]+)"[^>]*>(.*?)</form>', form_page, re.S)
    if not form:
        raise ValueError('Ingrossaturbücher search form not found')
    data = []
    for tag in re.findall(r'<input\b[^>]*type="hidden"[^>]*>', form[2]):
        name = re.search(r'name="([^"]+)"', tag)
        value = re.search(r'value="([^"]*)"', tag)
        if name:
            data.append((name[1], html.unescape(value[1]) if value else ''))
    # The first row's operator is one of the hidden inputs.
    for i in range(3):
        row = f'{PREFIX}[searchstrings][{i}]'
        data += [(f'{row}[type]', '2' if i == 0 else '1'),
                 (f'{row}[searchwords]', query if i == 0 else ''), (f'{row}[role]', '0')]
        if i:
            data.append((f'{row}[operator]', '10'))
    data += [(f'{PREFIX}[{key}]', value) for key, value in (
        ('startDate', ''), ('endDate', ''), ('itemsPerPage', str(PAGE_SIZE)),
        ('orderBy', '10'), ('ascDesc', '10'), ('submit', 'Suchen'))]
    return urljoin(ig.BASE_URL, html.unescape(form[1])), data


def parse_results(page):
    """Return the rows of one result page and the reported total."""
    count = re.search(r'Ihre Suche hat\s+(\d+|einen)\s+Treffer', page)
    if not count:
        if 'Nichts gefunden' in page:
            return [], 0
        raise ValueError('Could not read result count')
    rows = []
    blocks = re.split(r'<div id="hisodat-(\d+)" class="box listbox">', page)
    for record_id, block in zip(blocks[1::2], blocks[2::2]):
        title = re.search(r'<h3>(.*?)</h3>', block, re.S)
        if not title:
            raise ValueError(f'Result {record_id} has no signature')
        dating = re.search(r'<strong>Datierung:</strong>(.*?)</p>', block, re.S)
        rows.append({'id': record_id, 'url': ig.record_url(record_id),
                     'title': ' '.join(ig.plain(title[1]).split()),
                     'date': ig.parse_date(ig.plain(dating[1])) if dating else '9999'})
    return rows, 1 if count[1] == 'einen' else int(count[1])


def next_page_url(page, number):
    for href in re.findall(r'href="([^"]+)"', page):
        url = html.unescape(href)
        if re.search(rf'currentPage(?:%5D|\])={number}(?:&|$)', url):
            return urljoin(ig.BASE_URL, url)
    raise ValueError(f'Result page {number} is not linked')


def has_signature(document_dir, row):
    """Recognize the same signature and date imported through another archive."""
    for path in stored_document_paths(document_dir):
        try:
            document = read_document(path)
        except FileNotFoundError:
            continue
        if not compatible_dates(document.get('date'), row['date']):
            continue
        for entry in document.get('entries', []):
            if not isinstance(entry, dict):
                continue
            # A different source number is a different record with the same signature.
            if any(ig.ingrossaturbuecher_id(url) not in (None, row['id']) for url in values(entry.get('url'))):
                continue
            for source in values(entry.get('source')):
                if isinstance(source, str) and (citation_contains(source, row['title'])
                                                or same_record_citation(source, row['title'])):
                    return True
    return False


class Client:
    def __init__(self, delay, cache):
        self.delay = delay
        self.cache = cache
        self.opener = build_opener(HTTPCookieProcessor(CookieJar()))
        self.form_page = None

    def wait(self):
        stamp = self.cache / 'last-request'
        previous = float(stamp.read_text()) if stamp.exists() else 0
        time.sleep(max(0, self.delay - (time.time() - previous)))
        stamp.write_text(str(time.time()))

    def request(self, url, data=None):
        self.wait()
        body = urlencode(data).encode() if data is not None else None

        def read():
            request = Request(url, data=body, headers=ig.HEADERS)
            with self.opener.open(request, timeout=ig.REQUEST_TIMEOUT) as response:
                return response.read().decode('utf-8', 'replace')

        return retry_http_500(lambda: retry_get(read, self.delay, self.wait), self.wait)

    def first_page(self, query):
        if self.form_page is None:
            self.form_page = self.request(FORM_URL)
        return self.request(*form_request(self.form_page, query))

    def cache_path(self, query):
        cache_key = f'phrase-v1\0{query}'
        return self.cache / (hashlib.sha256(cache_key.encode()).hexdigest() + '.json')

    def cached(self, query):
        path = self.cache_path(query)
        if not path.exists():
            return None
        cached = json.loads(path.read_text(encoding='utf-8'))
        if cached.get('query') != query or len(cached['rows']) != cached['total']:
            raise ValueError('Invalid cached search')
        return cached

    def exists(self, query):
        if cached := self.cached(query):
            return cached['total'] > 0
        return parse_results(self.first_page(query))[1] > 0

    def search(self, query, limit):
        if cached := self.cached(query):
            print(f'Using cached search: {self.cache_path(query)}', file=sys.stderr)
            return cached['rows'][:limit], cached['total']
        rows, seen, total, number = [], set(), None, 1
        page = self.first_page(query)
        while True:
            found, count = parse_results(page)
            if total is not None and count != total:
                raise ValueError('Result count changed during pagination')
            total = count
            if not found and len(rows) < total:
                raise ValueError('Empty results page before end')
            for row in found:
                if row['id'] in seen:
                    raise ValueError('Duplicate result during pagination')
                seen.add(row['id'])
                rows.append(row)
            if len(rows) > total:
                raise ValueError('More results than reported')
            if len(rows) == total or (limit is not None and len(rows) >= limit):
                break
            number += 1
            page = self.request(next_page_url(page, number))
        if len(rows) == total:
            self.cache_path(query).write_text(json.dumps(
                {'query': query, 'total': total, 'rows': rows}, ensure_ascii=False, indent=2) + '\n',
                encoding='utf-8')
        return rows[:limit], total


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('query', help='exact phrase to search for; * may end a word')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--download', action='store_true', help='import records (default)')
    mode.add_argument('--list-only', action='store_true', help='list without downloading')
    mode.add_argument('--exists', action='store_true', help='print true or false without listing or importing results')
    parser.add_argument('--skip-existing', action='store_true')
    parser.add_argument('--limit', type=int)
    parser.add_argument('--delay', type=float, default=None, help='seconds between requests (overrides archive JSON)')
    parser.add_argument('--cache-dir', type=Path, default=CACHE)
    args = parser.parse_args()
    if args.delay is None:
        args.delay = search_delay('ingrossaturbuecher')
    query = args.query.strip()
    # The site serializes the query with semicolons when paginating.
    if not query or ';' in query:
        parser.error('query must not be empty or contain a semicolon')
    if not math.isfinite(args.delay) or args.delay < 1:
        parser.error('--delay must be at least 1 second')
    if args.limit is not None and args.limit < 1:
        parser.error('--limit must be positive')
    results = ResultsStore('ingrossaturbuecher')
    documents = ROOT / 'data/documents'
    args.cache_dir.mkdir(parents=True, exist_ok=True)
    with (args.cache_dir / 'session.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print('Another Ingrossaturbücher search is running; stopping', file=sys.stderr)
            return 1
        client = Client(args.delay, args.cache_dir)
        try:
            if args.exists:
                print('true' if results.exists(query, lambda: client.exists(query)) else 'false')
                return 0
            if results.get(query) is False:
                print('Skipping search: saved result is empty', file=sys.stderr)
                return 0
            rows, total = client.search(query, args.limit)
            results.record(query, total > 0)
            unavailable = []
            for i, row in enumerate(rows, 1):
                print(f'{i}. {row["title"]} ({row["date"]})\n   {row["url"]}', flush=True)
                if args.list_only:
                    continue
                if args.skip_existing and has_url(documents, row['url']):
                    print(f'Skipping existing URL: {row["url"]}', flush=True)
                    continue
                if args.skip_existing and has_signature(documents, row):
                    print(f'Skipping existing citation: {row["title"]}', flush=True)
                    continue
                client.wait()
                try:
                    path, updated = ig.create_record(row['url'])
                except ig.UnavailableRecord as exc:
                    unavailable.append(row['url'])
                    print(f'Skipped unavailable record: {exc}', file=sys.stderr)
                    continue
                print(f'{"Updated" if updated else "Saved"}: {path}', flush=True)
            print(f'Listed {len(rows)} of {total} catalogue results'
                  + (' (limited)' if len(rows) < total else ''), file=sys.stderr)
            if unavailable:
                print('NOT IMPORTED (site errors): ' + ' '.join(unavailable), file=sys.stderr)
            return 0
        except (OSError, ValueError, RuntimeError) as exc:
            print(f'Error: {exc}; stopping', file=sys.stderr)
            return 1


if __name__ == '__main__':
    raise SystemExit(main())
