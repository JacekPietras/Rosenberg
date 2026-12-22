#!/usr/bin/env python3
"""Validate document JSON files, warning and fixing simple document issues.

Examples:
    python3 scripts/linters/validate_documents.py
    python3 scripts/linters/validate_documents.py data/documents/1397-04-29.json
"""

import argparse
import json
import re
from pathlib import Path
import sys
from urllib.parse import parse_qs, urlsplit, urlunsplit

SCRIPTS_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS_ROOT))
from document_paths import json_paths
from given_names import name_groups
from place_names import resolve_place_names

ROOT = Path(__file__).resolve().parents[2]
DOCUMENT_FIELDS = ("date", "place", "label", "confidence", "research", "researchCount", "transcribed", "deleted", "entries", "facts", "guesses", "mention")
ENTRY_FIELDS = ("source", "url", "subheading", "summary", "german", "latin", "english", "img", "research")
SOURCE_SUFFIX = " (http://www.klaster.vyssibrod.cz)"
LANDESARCHIV_BW_HTTP_PREFIX = "http://www.landesarchiv-bw.de/plink/"
LANDESARCHIV_BW_HTTPS_PREFIX = "https://www.landesarchiv-bw.de/plink/"
REMOVABLE_BOILERPLATE = re.compile(
    r"\n\n(?:Formalbeschreibung: Ausfertigung"
    r"|Besiegelung/Beglaubigung: S anhängend"
    r"|Format: Folio cm"
    r"|(?:Umfang|Extent|Volume): \d+(?:[.,]\d+)? cm"
    r"|Format: \d+[.,]?\d*\s*x\s*\d+[.,]?\d*\s*cm)(?=\n|$)"
)
BRACKETED_VARIANT = re.compile(r"\(([^()\n]+)\)|\[([^\[\]\n]+)\]")
CANONICAL_VARIANTS = None


def load_canonical_variants():
    variants = {}
    canonicals = {}

    def add_group(group_id, forms):
        canonical = forms[0]
        for form in forms:
            variants.setdefault(form.casefold(), set()).add(group_id)
        canonicals[group_id] = canonical

    for index, (forms, _) in enumerate(name_groups((ROOT / "data/names.md").read_text(encoding="utf-8"))):
        add_group(("name", index), forms)
    places = json.loads((ROOT / "data/places.json").read_text(encoding="utf-8"))
    for index, place in enumerate(resolve_place_names(places)):
        forms = place.get("variations", [])
        if forms:
            add_group(("place", index), forms)
    return variants, canonicals


def canonical_variants():
    global CANONICAL_VARIANTS
    if CANONICAL_VARIANTS is None:
        CANONICAL_VARIANTS = load_canonical_variants()
    return CANONICAL_VARIANTS


def remove_bracketed_variants(text, variants):
    variants, canonicals = variants
    forms = sorted(variants, key=len, reverse=True)
    pieces = []
    cursor = 0
    for match in BRACKETED_VARIANT.finditer(text):
        right = (match.group(1) or match.group(2)).strip()
        right_groups = variants.get(right.casefold(), set())
        if "-" in right and re.fullmatch(r"[\w-]+", right) and len(right.replace("-", "")) >= 2:
            wildcard = re.compile("^" + ".*".join(map(re.escape, right.casefold().split("-"))) + "$", re.DOTALL)
            right_groups = right_groups | {
                group for form, groups in variants.items() if wildcard.fullmatch(form)
                for group in groups if group[0] == "place"
            }
        if not right_groups:
            continue
        prefix = text[:match.start()].rstrip()
        for form in forms:
            if prefix.casefold().endswith(form):
                start = len(prefix) - len(form)
                if start == 0 or not (prefix[start - 1].isalnum() or prefix[start - 1] == "_"):
                    shared_groups = variants[form].intersection(right_groups)
                    if shared_groups:
                        canonical = canonicals[sorted(shared_groups)[0]]
                        pieces.extend((text[cursor:start], canonical))
                        cursor = match.end()
                        break
    pieces.append(text[cursor:])
    return "".join(pieces)


def collect_files(paths):
    files = set()
    missing = []
    deleted = ROOT / "data/documents/deleted"
    for path in paths:
        resolved = path.resolve()
        if resolved.is_relative_to(deleted):
            continue
        if path.is_dir():
            files.update(item for item in json_paths(resolved, deleted) if item.is_file())
        elif path.is_file():
            files.add(resolved)
        else:
            missing.append(path)
    return sorted(files), missing


def display_path(path):
    try:
        return str(path.relative_to(ROOT))
    except ValueError:
        return str(path)


def canonical_url(value):
    """Return a comparison key for URLs with known equivalent archive routes."""
    parts = urlsplit(value.strip())
    host = parts.hostname.lower() if parts.hostname else ""

    # GDA Bayern serves the same record through archive.xhtml and archive.jsf.
    # Their `id` parameter identifies the record; parent and fragment values
    # only control the viewer state.
    if host == "www.gda.bayern.de" and parts.path in {
        "/gvl/archive.xhtml",
        "/gvl/archive.jsf",
    }:
        record_id = parse_qs(parts.query).get("id", [None])[0]
        if record_id is not None:
            return ("gda.bayern.de", record_id)

    # Ignore fragments and normalize scheme/host casing for ordinary duplicate
    # links, while retaining paths and query parameters.
    return urlunsplit((parts.scheme.lower(), parts.netloc.lower(), parts.path, parts.query, ""))


def reorder_fields(value, field_order):
    """Order known fields first, preserving the order of unknown fields."""
    ordered_keys = [key for key in field_order if key in value]
    ordered_keys.extend(key for key in value if key not in field_order)
    return {key: value[key] for key in ordered_keys}


def has_proposed_label(labels):
    if isinstance(labels, str):
        labels = [labels]
    return isinstance(labels, list) and any(
        isinstance(label, str) and re.match(r"^proposed:\s*\S", label, re.IGNORECASE)
        for label in labels
    )


def has_review_label(labels):
    return labels == "to review" or isinstance(labels, list) and "to review" in labels


def order_document(document):
    variants = canonical_variants()
    changed = False
    if "delete" in document:
        document = dict(document)
        legacy_deleted = document.pop("delete")
        document.setdefault("deleted", legacy_deleted)
        changed = True
    reordered = reorder_fields(document, DOCUMENT_FIELDS)
    labels = reordered.get("label")
    if reordered.get("deleted") is True:
        if labels == "to review":
            reordered.pop("label")
            changed = True
        elif isinstance(labels, list) and "to review" in labels:
            labels = [label for label in labels if label != "to review"]
            if not labels:
                reordered.pop("label")
            else:
                reordered["label"] = labels[0] if len(labels) == 1 else labels
            changed = True
            labels = reordered.get("label")
    if isinstance(labels, list) and len(labels) == 1:
        reordered["label"] = labels[0]
        changed = True
    if "confidence" in reordered and not has_proposed_label(reordered.get("label")):
        reordered.pop("confidence")
        changed = True
    if "researchCount" in reordered and not has_review_label(reordered.get("label")):
        reordered.pop("researchCount")
        changed = True
    if reordered.get("deleted") == "true":
        reordered["deleted"] = True
        changed = True
    entries = reordered.get("entries")
    if isinstance(entries, list):
        for entry in entries:
            if not isinstance(entry, dict):
                continue
            images = entry.get("img")
            if not isinstance(images, list):
                images = [images] if isinstance(images, dict) else []
            for image in images:
                if isinstance(image, dict) and image.get("deleted") == "true":
                    image["deleted"] = True
                    changed = True
    if reordered.get("place") in ("....", "o. O.", "‒", ""):
        del reordered["place"]
        changed = True
    elif isinstance(reordered.get("place"), str):
        place = reordered["place"]
        if (place.startswith("(") and place.endswith(")")) or (
            place.startswith("[") and place.endswith("]")
        ):
            reordered["place"] = place[1:-1]
            changed = True
    changed |= list(reordered) != list(document)
    entries = reordered.get("entries")
    if isinstance(entries, list):
        ordered_entries = []
        for entry in entries:
            if isinstance(entry, dict):
                cleaned_entry = dict(entry)
                for language in ("german", "latin", "english"):
                    text = cleaned_entry.get(language)
                    if isinstance(text, str):
                        cleaned_text = (
                            remove_bracketed_variants(text, variants)
                            if language == "english" else text
                        )
                        cleaned_text = re.sub(r"\n\n(?:Seal: Seal|Siegel: Siegel)\s*$", "", cleaned_text)
                        cleaned_text = REMOVABLE_BOILERPLATE.sub("", cleaned_text)
                        if cleaned_text != text:
                            cleaned_entry[language] = cleaned_text
                            changed = True
                source = cleaned_entry.get("source")
                if isinstance(source, str) and SOURCE_SUFFIX in source:
                    cleaned_entry["source"] = source.replace(SOURCE_SUFFIX, "")
                    changed = True
                elif isinstance(source, list):
                    cleaned_source = [
                        item.replace(SOURCE_SUFFIX, "")
                        if isinstance(item, str) else item
                        for item in source
                    ]
                    if cleaned_source != source:
                        cleaned_entry["source"] = cleaned_source
                        changed = True
                urls = cleaned_entry.get("url")
                if isinstance(urls, str) and urls.startswith(LANDESARCHIV_BW_HTTP_PREFIX):
                    cleaned_entry["url"] = urls.replace(
                        LANDESARCHIV_BW_HTTP_PREFIX, LANDESARCHIV_BW_HTTPS_PREFIX, 1
                    )
                    changed = True
                elif isinstance(urls, list):
                    corrected_urls = [
                        url.replace(LANDESARCHIV_BW_HTTP_PREFIX, LANDESARCHIV_BW_HTTPS_PREFIX, 1)
                        if isinstance(url, str) and url.startswith(LANDESARCHIV_BW_HTTP_PREFIX)
                        else url
                        for url in urls
                    ]
                    if corrected_urls != urls:
                        cleaned_entry["url"] = urls = corrected_urls
                        changed = True
                    https_urls = {
                        urlunsplit(("https", *urlsplit(url)[1:]))
                        for url in urls
                        if isinstance(url, str) and urlsplit(url).scheme.lower() == "https"
                    }
                    filtered_urls = [
                        url for url in urls
                        if not (
                            isinstance(url, str)
                            and urlsplit(url).scheme.lower() == "http"
                            and urlunsplit(("https", *urlsplit(url)[1:])) in https_urls
                        )
                    ]
                    unique_urls = []
                    for url in filtered_urls:
                        if not isinstance(url, str) or url not in unique_urls:
                            unique_urls.append(url)
                    filtered_urls = unique_urls
                    if len(filtered_urls) != len(urls):
                        cleaned_entry["url"] = filtered_urls
                        changed = True
                    if len(filtered_urls) == 1 and isinstance(filtered_urls[0], str):
                        cleaned_entry["url"] = filtered_urls[0]
                        changed = True
                for field in ("facts", "guesses"):
                    if cleaned_entry.get(field) == []:
                        del cleaned_entry[field]
                        changed = True
                ordered_entry = reorder_fields(cleaned_entry, ENTRY_FIELDS)
                changed |= list(ordered_entry) != list(entry)
                ordered_entries.append(ordered_entry)
            else:
                ordered_entries.append(entry)
        reordered["entries"] = ordered_entries
    return reordered, changed


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument(
        "--all",
        action="store_true",
        help="validate records in the active collection normally skipped by document validation",
    )
    parser.add_argument("paths", nargs="*", type=Path, help="document JSON files or directories (default: data/documents)")
    args = parser.parse_args(argv)

    files, missing = collect_files(args.paths or [ROOT / "data/documents"])
    errors = 0
    warnings = 0

    for path in missing:
        print(f"{path}: error: input path does not exist or is not a file/directory")
        errors += 1

    for path in files:
        try:
            document = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, UnicodeError, ValueError) as exc:
            print(f"{display_path(path)}: error: cannot read JSON: {exc}")
            errors += 1
            continue

        if isinstance(document, dict):
            if document.get("deleted") is not True:
                labels = document.get("label")
                if labels is None or labels == "" or labels == []:
                    document["label"] = "to review"
                    try:
                        original = path.read_text(encoding="utf-8")
                        trailing_newline = original.endswith("\n")
                        updated = json.dumps(document, ensure_ascii=False, indent=2)
                        if trailing_newline:
                            updated += "\n"
                        path.write_text(updated, encoding="utf-8")
                        print(f"{display_path(path)}: added review label to unlabeled document")
                    except (OSError, UnicodeError) as exc:
                        print(f"{display_path(path)}: error: cannot add review label: {exc}")
                        errors += 1
            if not args.all and document.get("deleted") is True:
                labels = document.get("label")
                if labels == "to review":
                    document.pop("label")
                elif isinstance(labels, list) and "to review" in labels:
                    labels = [label for label in labels if label != "to review"]
                    if labels:
                        document["label"] = labels[0] if len(labels) == 1 else labels
                    else:
                        document.pop("label")
                else:
                    labels = None
                confidence_removed = (
                    "confidence" in document
                    and not has_proposed_label(document.get("label"))
                )
                if confidence_removed:
                    document.pop("confidence", None)
                count_removed = "researchCount" in document
                document.pop("researchCount", None)
                if labels is not None or confidence_removed or count_removed:
                    try:
                        original = path.read_text(encoding="utf-8")
                        trailing_newline = original.endswith("\n")
                        updated = json.dumps(document, ensure_ascii=False, indent=2)
                        if trailing_newline:
                            updated += "\n"
                        path.write_text(updated, encoding="utf-8")
                        action = (
                            "removed review label from deleted document"
                            if labels is not None
                            else "removed classification metadata from deleted document"
                        )
                        print(f"{display_path(path)}: {action}")
                    except (OSError, UnicodeError) as exc:
                        print(f"{display_path(path)}: error: cannot normalize deleted document: {exc}")
                        errors += 1
                continue
            labels = document.get("label", [])
            if isinstance(labels, str):
                labels = [labels]
            if not args.all and isinstance(labels, list) and {"Czechia", "Schenk", "Mönch"}.intersection(labels):
                document, reordered = order_document(document)
                if reordered:
                    try:
                        original = path.read_text(encoding="utf-8")
                        trailing_newline = original.endswith("\n")
                        updated = json.dumps(document, ensure_ascii=False, indent=2)
                        if trailing_newline:
                            updated += "\n"
                        path.write_text(updated, encoding="utf-8")
                        print(f"{display_path(path)}: reordered document fields")
                    except (OSError, UnicodeError) as exc:
                        print(f"{display_path(path)}: error: cannot reorder fields: {exc}")
                        errors += 1
                continue

        if isinstance(document, dict):
            document, reordered = order_document(document)
            if reordered:
                try:
                    original = path.read_text(encoding="utf-8")
                    trailing_newline = original.endswith("\n")
                    updated = json.dumps(document, ensure_ascii=False, indent=2)
                    if trailing_newline:
                        updated += "\n"
                    path.write_text(updated, encoding="utf-8")
                    print(f"{display_path(path)}: reordered document fields")
                except (OSError, UnicodeError) as exc:
                    print(f"{display_path(path)}: error: cannot reorder fields: {exc}")
                    errors += 1
                    continue
            for key in document:
                if key not in DOCUMENT_FIELDS and key != "abstract":
                    print(f"{display_path(path)}#/{key}: warning: unexpected document field {key!r}")
                    warnings += 1
            if "research" in document and not isinstance(document["research"], str):
                print(f"{display_path(path)}#/research: error: expected a string")
                errors += 1
            if "researchCount" in document and (type(document["researchCount"]) is not int
                    or document["researchCount"] < 0):
                print(f"{display_path(path)}#/researchCount: error: expected a nonnegative integer")
                errors += 1
            if "confidence" in document and (isinstance(document["confidence"], bool)
                    or not isinstance(document["confidence"], (int, float))
                    or not 0 <= document["confidence"] <= 1):
                print(f"{display_path(path)}#/confidence: error: expected a number from 0 to 1")
                errors += 1

        def reject_abstract(value, location):
            nonlocal errors
            if isinstance(value, dict):
                for key, child in value.items():
                    child_location = f"{location}/{key.replace('~', '~0').replace('/', '~1')}"
                    if key == "abstract":
                        print(
                            f"{display_path(path)}#{child_location}: error: "
                            "unsupported field `abstract`; consult specs/json-formats.md"
                        )
                        errors += 1
                    else:
                        reject_abstract(child, child_location)
            elif isinstance(value, list):
                for child_index, child in enumerate(value):
                    reject_abstract(child, f"{location}/{child_index}")

        reject_abstract(document, "")

        entries = document.get("entries") if isinstance(document, dict) else None
        if not isinstance(entries, list):
            print(f"{display_path(path)}: error: expected an entries array")
            errors += 1
            continue

        for index, entry in enumerate(entries):
            if not isinstance(entry, dict):
                print(f"{display_path(path)}#/entries/{index}: error: expected an entry object")
                errors += 1
                continue
            urls = entry.get("url")
            if isinstance(urls, str):
                urls = [urls]
            if isinstance(urls, list):
                seen_urls = set()
                for url_index, url in enumerate(urls):
                    if not isinstance(url, str):
                        continue
                    if urlsplit(url.strip()).hostname and urlsplit(url.strip()).hostname.lower() == "www2.landesarchiv-bw.de":
                        print(
                            f"{display_path(path)}#/entries/{index}/url/{url_index}: warning: "
                            "this is not a Landesarchiv BW permalink; use "
                            "`http://www.landesarchiv-bw.de/plink/...`"
                        )
                        warnings += 1
                    key = canonical_url(url)
                    if key in seen_urls:
                        print(
                            f"{display_path(path)}#/entries/{index}/url/{url_index}: "
                            "warning: URL duplicates an earlier URL in this entry"
                        )
                        warnings += 1
                    else:
                        seen_urls.add(key)

            english = entry.get("english")
            if not isinstance(english, str) or not english.strip():
                print(f"{display_path(path)}#/entries/{index}/english: warning: missing English text")
                warnings += 1
            if "latin" in entry and "german" in entry:
                print(
                    f"{display_path(path)}#/entries/{index}: warning: both `latin` and `german` "
                    "are present; check whether this is intentional"
                )
                warnings += 1
            if "date" in entry:
                print(
                    f"{display_path(path)}#/entries/{index}/date: warning: `date` belongs "
                    "on the document, not the entry"
                )
                warnings += 1
            for key in entry:
                if key not in ENTRY_FIELDS and key not in {"abstract", "date"}:
                    print(
                        f"{display_path(path)}#/entries/{index}/{key}: "
                        f"warning: unexpected entry field {key!r}"
                    )
                    warnings += 1

    print(f"Checked documents: {len(files)} file(s), {warnings} warning(s), {errors} error(s).")
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
