"""Preserve existing document entries while adding downloaded metadata."""
from __future__ import annotations

import calendar
import json
import re
import time
from datetime import date
from pathlib import Path
from urllib.parse import parse_qsl, urlsplit


def values(value):
    return value if isinstance(value, list) else [value] if value else []


def stored_document_paths(document_dir: Path, pattern='*.json'):
    yield from document_dir.glob(pattern)
    yield from (document_dir / 'deleted').rglob(pattern)


def read_document(path: Path):
    """Read document JSON, allowing a concurrent in-place write to finish."""
    try:
        return json.loads(path.read_text(encoding='utf-8'))
    except (json.JSONDecodeError, UnicodeDecodeError):
        time.sleep(0.05)
    try:
        return json.loads(path.read_text(encoding='utf-8'))
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise ValueError(f'Invalid document JSON in {path}: {exc}') from exc


INGROSSATURBUECHER_HOSTS = {'ingrossaturbuecher.de', 'www.ingrossaturbuecher.de'}


def ingrossaturbuecher_id(url):
    """Return the source number from any form of an Ingrossaturbücher record URL."""
    parts = urlsplit(url)
    if parts.scheme not in {'http', 'https'} or parts.hostname not in INGROSSATURBUECHER_HOSTS:
        return None
    if match := re.fullmatch(r'/id/source/(\d+)/?', parts.path):
        return match[1]
    query = dict(parse_qsl(parts.query))
    value = query.get('tx_hisodat_sources[source]') or query.get('tx_hisodat_search[source]', '')
    return value if re.fullmatch(r'\d+', value) else None


def image_key(src):
    """Ingrossaturbücher serves the same scan over HTTP and HTTPS."""
    if isinstance(src, str):
        parts = urlsplit(src)
        if parts.hostname in INGROSSATURBUECHER_HOSTS:
            return 'ingrossaturbuecher', parts.path, parts.query
    return src


def normalized_url(url):
    """Normalize known alternate forms of the same archive record URL."""
    if record_id := ingrossaturbuecher_id(url):
        return f'https://www.ingrossaturbuecher.de/id/source/{record_id}'
    parts = urlsplit(url)
    if parts.hostname == 'www.gda.bayern.de' and parts.path in {
            '/gvl/archive.jsf', '/gvl/archive.xhtml'}:
        query = tuple(sorted((key, value) for key, value in parse_qsl(parts.query)
                             if key != 'parent_id'))
        return parts.scheme, parts.netloc, '/gvl/archive.xhtml', query
    return url


PART_LABEL = r'(Aussteller|Empfänger|Siegel|Siegler|Siegelbeschreibung|Besiegelung/Beglaubigung|Zeugen|Laufzeit|Enthält-/Darin-Vermerke|Vermerke|Enthält(?:\s+u\.\s*a\.)?|Umfang|Format|Formalbeschreibung)\s*:\s*'
SPECIAL_PART = re.compile(r'(?:^|\n+)' + PART_LABEL, re.M | re.I)
# Some catalogues run the labels into the abstract. Used only to compare texts.
INLINE_LABEL = re.compile(r'(?<!\S)' + PART_LABEL, re.I)
# A shorter opening, such as "Revers.", is too generic to identify a document.
MIN_ABSTRACT_BEFORE_INLINE_LABEL = 100


def normalized(text):
    return ' '.join(text.split())


def citation_contains(existing, incoming):
    """Recognize a complete citation optionally followed by a parenthetical reference."""
    existing, incoming = normalized(existing).casefold(), normalized(incoming).casefold()
    return bool(incoming and (existing == incoming or existing.startswith(incoming + ' (')))


def same_mib_signature(first, second):
    """Match a bare MIB signature with one prefixed by the holding institute."""
    first, second = normalized(first).casefold(), normalized(second).casefold()
    short, long = sorted((first, second), key=len)
    return short.startswith('sta wü, mib ') and (long == short or long.endswith(', ' + short))


# Printed Mainz regest volumes, as numbered by Ingrossaturbücher and Regesta Imperii.
MAINZ_REGESTS = {'vogt': '1,1', 'otto': '1,2', 'vigener': '2,1'}


def mainz_regest(citation):
    """Return (volume, number) for a short Mainz archbishops' regest citation."""
    citation = normalized(citation).casefold()
    if match := re.fullmatch(r'(vogt|otto|vigener), rggebmz nr\. (\d+)', citation):
        return MAINZ_REGESTS[match[1]], match[2]
    if match := re.fullmatch(r'riplus regg\. eb mainz (\d)[,.](\d) n\. (\d+)', citation):
        return f'{match[1]},{match[2]}', match[3]
    return None


def same_record_citation(first, second):
    """Recognize one record cited in the forms used by different catalogues."""
    regest = mainz_regest(first)
    return same_mib_signature(first, second) or regest is not None and regest == mainz_regest(second)


def text_parts(text):
    matches = list(SPECIAL_PART.finditer(text))
    main = text[:matches[0].start()].strip() if matches else text.strip()
    parts = [(match[1], text[match.end():matches[i + 1].start() if i + 1 < len(matches) else len(text)].strip())
             for i, match in enumerate(matches)]
    return main, parts


def merge_text(old, new):
    old_main, old_parts = text_parts(old)
    new_main, new_parts = text_parts(new)
    if not normalized(old_main) or normalized(old_main) != normalized(new_main):
        return old
    main = max((old_main, new_main), key=len)
    parts = []
    for label, content in old_parts + new_parts:
        if not content:
            continue
        for i, (known_label, known_content) in enumerate(parts):
            if label.casefold() != known_label.casefold():
                continue
            if normalized(content) in normalized(known_content):
                break
            if normalized(known_content) in normalized(content):
                parts[i] = (known_label, content)
                break
        else:
            parts.append((label, content))
    return main + ''.join(f'\n\n{label}: {content}' for label, content in parts)


def abstract(text):
    """Return the text before its first label, for matching records."""
    main = text_parts(text)[0]
    label = INLINE_LABEL.search(main)
    if label and label.start() >= MIN_ABSTRACT_BEFORE_INLINE_LABEL:
        main = main[:label.start()]
    return normalized(main)


def texts(entry):
    return {main for key in ('german', 'latin', 'summary')
            if isinstance((value := entry.get(key)), str)
            and (main := abstract(value))}


def date_span(value):
    """Return inclusive date bounds for a supported document date."""
    if not isinstance(value, str):
        return None
    value = value.strip()
    uncertain_year = re.fullmatch(r'(\d{2,3})(X{1,2})', value)
    if uncertain_year and len(value) == 4:
        start = int(value.replace('X', '0'))
        end = int(value.replace('X', '9'))
        return date(start, 1, 1), date(end, 12, 31)
    if '--' in value or '/' in value:
        separator = '--' if '--' in value else '/'
        start, end = value.split(separator, 1)
        start_span, end_span = date_span(start), date_span(end)
        if start_span and end_span:
            return start_span[0], end_span[1]
        return None
    year_range = re.fullmatch(r'(\d{4})-(\d{4})', value)
    if year_range:
        return date(int(year_range[1]), 1, 1), date(int(year_range[2]), 12, 31)
    match = re.fullmatch(r'(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?', value)
    if not match:
        return None
    year, month, day = match.groups()
    year = int(year)
    if month is None:
        return date(year, 1, 1), date(year, 12, 31)
    month = int(month)
    if month < 1 or month > 12:
        return None
    if day is None:
        return date(year, month, 1), date(year, month, calendar.monthrange(year, month)[1])
    try:
        exact = date(year, month, int(day))
    except ValueError:
        return None
    return exact, exact


def compatible_dates(existing, incoming):
    if existing == incoming:
        return True
    existing_span, incoming_span = date_span(existing), date_span(incoming)
    return bool(existing_span and incoming_span
                and existing_span[0] <= incoming_span[1]
                and incoming_span[0] <= existing_span[1])


def merge_entry(entry, incoming, transcribed=False):
    for key, new in incoming.items():
        if not new:
            continue
        if key in ('source', 'url'):
            items = list(values(entry.get(key)))
            for value in values(new):
                if key == 'source' and isinstance(value, str) and any(
                        isinstance(item, str) and (citation_contains(item, value) or same_mib_signature(item, value))
                        for item in items):
                    continue
                if value not in items:
                    items.append(value)
            if items:
                entry[key] = items[0] if len(items) == 1 else items
        elif key == 'img':
            old = list(values(entry.get('img')))
            known = {image_key(item.get('src') if isinstance(item, dict) else item) for item in old}
            for item in values(new):
                src = item.get('src') if isinstance(item, dict) else item
                if src and image_key(src) not in known:
                    old.append(item)
                    known.add(image_key(src))
            if old:
                entry['img'] = old
        elif key in ('german', 'latin') and transcribed:
            continue
        elif key in ('german', 'latin', 'summary') and isinstance(entry.get(key), str) and isinstance(new, str):
            entry[key] = merge_text(entry[key], new)
        elif key not in entry or entry[key] in (None, '', []):
            entry[key] = new


def save_record(record, document_dir: Path):
    document_dir.mkdir(parents=True, exist_ok=True)
    date = str(record['date'])
    # Range endpoints belong in document metadata; filenames use the beginning.
    date = re.split(r'/|--', date, maxsplit=1)[0]
    if re.fullmatch(r'\d{4}-\d{4}', date):
        date = date[:4]
    date_start = re.match(r'^(\d{4}-\d{2}-\d{2})(?:_|$)', date)
    if date_start:
        date = date_start.group(1)
    stem = re.sub(r'[^0-9X-]+', '_', date)
    pattern = re.compile(rf'{re.escape(stem)}(?:_(\d+))?\.json$')
    paths = sorted((p for p in stored_document_paths(document_dir, f'{stem}*.json') if pattern.fullmatch(p.name)),
                   key=lambda p: (p.parent != document_dir, int(pattern.fullmatch(p.name).group(1) or 1), p.name))
    incoming = record['entries'][0]
    incoming_sources = set(values(incoming.get('source')))
    incoming_urls = {normalized_url(url) for url in values(incoming.get('url'))}
    incoming_texts = texts(incoming)
    incoming_ids = {ingrossaturbuecher_id(url) for url in values(incoming.get('url'))} - {None}
    # A verified URL identifies a record even when its saved date has a
    # different precision (or the archive has corrected its date).
    for mode in ('url', 'source', 'text'):
        if mode == 'url' and not incoming_urls or mode == 'source' and not incoming_sources or mode == 'text' and not incoming_texts:
            continue
        candidates = paths if mode == 'source' else sorted(stored_document_paths(document_dir))
        for path in candidates:
            try:
                document = read_document(path)
            except FileNotFoundError:
                continue  # A document may have moved into deleted since enumeration.
            for entry in document.get('entries', []):
                if not isinstance(entry, dict):
                    continue
                existing_urls = {normalized_url(url) for url in values(entry.get('url'))}
                existing_sources = values(entry.get('source'))
                if mode == 'url':
                    match = bool(incoming_urls.intersection(existing_urls))
                elif mode == 'source':
                    match = any(citation_contains(old, new) or citation_contains(new, old)
                                or same_record_citation(old, new)
                                for old in existing_sources for new in incoming_sources
                                if isinstance(old, str) and isinstance(new, str))
                else:
                    match = bool(incoming_texts.intersection(texts(entry)))
                if mode == 'text' and (str(record.get('date')) == '9999'
                                      or str(document.get('date')) == '9999'
                                      or not compatible_dates(document.get('date'), record.get('date'))):
                    match = False
                # Records with different source numbers share folios and formulae.
                existing_ids = {ingrossaturbuecher_id(url) for url in values(entry.get('url'))} - {None}
                if mode != 'url' and incoming_ids and existing_ids and not incoming_ids & existing_ids:
                    match = False
                if not match:
                    continue
                before = json.dumps(document, ensure_ascii=False, sort_keys=True)
                merge_entry(entry, incoming, document.get('transcribed') is True)
                if json.dumps(document, ensure_ascii=False, sort_keys=True) != before:
                    try:
                        handle = path.open('r+', encoding='utf-8')
                    except FileNotFoundError:
                        # The viewer may have moved the record since it was read.
                        path = document_dir / 'deleted' / path.relative_to(document_dir)
                        handle = path.open('r+', encoding='utf-8')
                    with handle:
                        handle.write(json.dumps(document, ensure_ascii=False, indent=2) + '\n')
                        handle.truncate()
                return path, True
    suffixes = [int(m.group(1)) for p in paths if (m := pattern.fullmatch(p.name)) and m.group(1)]
    output = document_dir / (f'{stem}_{max(suffixes, default=1) + 1}.json' if paths else f'{stem}.json')
    output.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return output, False


def has_url(document_dir: Path, url: str) -> bool:
    wanted = normalized_url(url)
    for path in stored_document_paths(document_dir):
        try:
            document = read_document(path)
        except FileNotFoundError:
            continue
        for entry in document.get('entries', []):
            if isinstance(entry, dict) and wanted in {
                    normalized_url(existing) for existing in values(entry.get('url'))}:
                return True
    return False


def has_source(document_dir: Path, source: str) -> bool:
    """Return whether an entry contains the archival citation."""
    def citation(value):
        value = re.sub(r'[{}]', ' ', value)
        return ' '.join(value.split()).casefold()

    def reference_suffix(value):
        match = re.search(r'(,\s*|\s+)verweisung$', value)
        return (',' if match.group(1).startswith(',') else ' ') if match else None

    wanted = citation(source)
    if not wanted:
        return False
    for path in stored_document_paths(document_dir):
        try:
            document = read_document(path)
        except FileNotFoundError:
            continue
        for entry in document.get('entries', []):
            if isinstance(entry, dict) and any(
                    (wanted == citation(existing) or (len(wanted) >= 12 and wanted in citation(existing)))
                    and reference_suffix(wanted) == reference_suffix(citation(existing))
                    for existing in values(entry.get('source'))
                    if isinstance(existing, str)):
                return True
    return False
