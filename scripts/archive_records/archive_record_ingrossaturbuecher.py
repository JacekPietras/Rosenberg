#!/usr/bin/env python3
"""Create a review document record from a Mainzer Ingrossaturbücher record URL."""

from __future__ import annotations

import argparse
import html
import re
import sys
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urljoin
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "archive_search"))
from search_retry import retry_http_500

from archive_record_dates import MONTHS
from archive_record_storage import ingrossaturbuecher_id, save_record

REPOSITORY_ROOT = Path(__file__).resolve().parent.parent.parent
DOCUMENT_DIR = REPOSITORY_ROOT / "data" / "documents"
BASE_URL = "https://www.ingrossaturbuecher.de/"
# The site answers HTTP 500 to requests without an Accept header.
HEADERS = {"User-Agent": "RosenbergResearch/1.0", "Accept": "*/*"}
REQUEST_TIMEOUT = 60
RECORD_RETRY_DELAY = 5
# Some /id/source pages render empty; the search detail view still has the record.
DETAILS_URL = (BASE_URL + "index.php?id=210&tx_hisodat_search%5Bsource%5D={}"
               "&tx_hisodat_search%5Baction%5D=searchdetails&tx_hisodat_search%5Bcontroller%5D=Sources")
RECORD_MARKER = '<div class="box identification">'


def record_url(record_id: str) -> str:
    return f"{BASE_URL}id/source/{record_id}"


def plain(fragment: str) -> str:
    """Text of an HTML fragment, without adding spaces inside words."""
    fragment = re.sub(r"<(script|style)\b.*?</\1>", "", fragment, flags=re.S | re.I)
    # Source line breaks are layout only; block tags carry the paragraphs.
    fragment = re.sub(r"\s+", " ", fragment)
    fragment = re.sub(r"</?(?:p|br|div|li|ul|ol|table|tr|h\d)\b[^>]*>", "\n", fragment, flags=re.I)
    text = html.unescape(re.sub(r"<[^>]+>", "", fragment))
    return "\n\n".join(line for part in text.split("\n") if (line := " ".join(part.split())))


class UnavailableRecord(ValueError):
    """The site cannot render this record."""


def get_page(url: str, timeout: float = REQUEST_TIMEOUT) -> str:
    def read():
        # A reused Request remembers redirects and reports a false loop on retry.
        with urlopen(Request(url, headers=HEADERS), timeout=timeout) as response:
            return response.read().decode("utf-8", "replace")

    def read_record():
        try:
            return read()
        except HTTPError as exc:
            if exc.code != 500:
                raise
            # Some records fail permanently; do not spend the long backoff on them.
            exc.close()
            time.sleep(RECORD_RETRY_DELAY)
        try:
            return read()
        except HTTPError as exc:
            if exc.code != 500:
                raise
            raise UnavailableRecord(f"Ingrossaturbücher returns HTTP 500 for {url}") from exc

    return retry_http_500(read_record)


def record_page(record_id: str, get=get_page) -> str:
    page = get(record_url(record_id))
    if RECORD_MARKER not in page:
        page = get(DETAILS_URL.format(record_id))
    if RECORD_MARKER not in page:
        raise UnavailableRecord(f"Ingrossaturbücher shows no record for source {record_id}")
    return page


def record_images(page: str) -> list[tuple[str, str]]:
    """Return (folio caption, full-size image URL) pairs in viewer order."""
    scans = page.partition('<div id="scans">')[2].partition('<div id="zoomcontainer">')[0]
    images = []
    for href, caption in re.findall(
            r'<figure>\s*<a\s+href="([^"]+)".*?<figcaption>(.*?)</figcaption>', scans, re.S):
        url = urljoin(BASE_URL, quote(html.unescape(href), safe=":/%?=&"))
        images.append((plain(caption), url))
    return images


def parse_date(value: str) -> str:
    """Convert a regest's Datierung to the project's date forms, or 9999."""
    text = re.sub(r"\[[a-z]\]", "", value)
    text = re.sub(r"[\[\]()?]", "", text)
    parts = [part for part in re.split(r"\s+(?:bis|oder)\s+|\s*[-–/]\s*", text.strip()) if part]
    dates = []
    month = year = None
    # Read right to left: "99. bis 99. Juli 9999" shares month and year.
    for part in reversed(parts):
        found_year = re.search(r"(?<!\d)(\d{3,4})(?!\d)", part)
        year = found_year[1].zfill(4) if found_year else year
        if not year:
            continue
        found_month = next((number for word in re.findall(r"[A-Za-zÄÖÜäöü]+", part)
                            if (number := MONTHS.get(word.casefold()) or MONTHS.get(word[:3].casefold()))), None)
        day = re.search(r"(?<!\d)(\d{1,2})\.", part)
        if found_month:
            month = found_month
        elif found_year and not day:
            month = None
        result = year
        if month and (found_month or day):
            result += f"-{month:02d}"
            if day:
                result += f"-{int(day[1]):02d}"
        dates.append(result)
    if not dates:
        return "9999"
    start, end = min(dates), max(dates)
    if start == end:
        return start
    if len(start) == len(end) == 4:
        return f"{start}-{end}"
    return f"{start}/{end}"


def parse_record(page: str, record_id: str) -> dict[str, object]:
    identification = page.partition(RECORD_MARKER)[2].partition("</div>")[0]
    signature_node = re.search(r"<h2>(.*?)</h2>", identification, re.S)
    signature = " ".join(plain(signature_node[1]).split()) if signature_node else ""
    dating_node = re.search(r"<strong>Datierung:</strong>(.*?)</p>", identification, re.S)
    dating = " ".join(plain(dating_node[1]).split()) if dating_node else ""

    contents = page.partition('<div class="box contents">')[2].partition("<h3>Quellenansicht</h3>")[0]
    headings = list(re.finditer(r"<p>\s*<strong>([^<]+):</strong>\s*</p>", contents))
    sections = {}
    for index, heading in enumerate(headings):
        end = headings[index + 1].start() if index + 1 < len(headings) else len(contents)
        if text := plain(contents[heading.end():end]):
            sections[plain(heading[1])] = text
    body = [sections.pop(name) for name in ("Kopfregest", "Vollregest") if name in sections]
    if not signature or not body:
        raise ValueError(f"Ingrossaturbücher source {record_id} has no signature or regest text")
    body.extend(f"{name}: {text}" for name, text in sections.items())
    date = parse_date(dating)
    if re.search(r"\b(?:vor|nach|um|oder|wohl|ca)\b|\?", dating, re.I):
        body.append(f"Vermerke: Datierung im Regest: {dating}")

    entry: dict[str, object] = {"source": signature, "url": record_url(record_id),
                                "german": "\n\n".join(body)}
    if images := record_images(page):
        entry["img"] = [{"src": url} for _, url in images]
    record: dict[str, object] = {"date": date, "label": ["to review"], "entries": [entry]}
    places = re.search(r"<strong>Ausstellungsorte?:</strong>\s*</p>\s*<ul>(.*?)</ul>", page, re.S)
    if places and (first := re.search(r"<a\b[^>]*>(.*?)</a>", places[1], re.S)):
        place = " ".join(plain(first[1]).split()).split(" : ")[0].removesuffix(" - Stadt")
        if place:
            record["place"] = place
    return record


def create_record(url: str) -> tuple[Path, bool]:
    record_id = ingrossaturbuecher_id(url)
    if record_id is None:
        raise ValueError("Expected an https://www.ingrossaturbuecher.de/id/source/NUMBER URL")
    return save_record(parse_record(record_page(record_id), record_id), DOCUMENT_DIR)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url", help="Ingrossaturbücher record URL")
    args = parser.parse_args()
    try:
        path, updated = create_record(args.url)
    except (OSError, ValueError, HTTPError, URLError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    print(f"Only updated existing file: {path.relative_to(REPOSITORY_ROOT)}" if updated
          else path.relative_to(REPOSITORY_ROOT))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
