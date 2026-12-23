#!/usr/bin/env python3
"""Find non-normalized personal names in English text in documents and books.

Examples:
    python3 scripts/linters/validate_english_names.py
    python3 scripts/linters/validate_english_names.py data/documents/1466-10-25.json

This tool normalizes unambiguous name variants in English text using
``data/names.md``, ``data/by-names.md``, and ``data/places.json``.
"""

import argparse
from collections import defaultdict
import json
from pathlib import Path
import re
import sys

SCRIPTS_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS_ROOT))

from given_names import name_groups
from document_paths import json_paths
from place_names import GENERIC_BUILDING_NAMES, canonical_place_name, resolve_place_names

ROOT = SCRIPTS_ROOT.parent
ROSENBERG_FAMILY_LABELS = {'rosenbach', 'uissigheim', 'schenk'}


def load_variants():
    given_names = {}
    for forms, _ in name_groups((ROOT / 'data/names.md').read_text(encoding='utf-8')):
        for form in forms:
            given_names[form.casefold()] = forms[0]
    by_names = {
        form.casefold(): forms[0]
        for forms, _ in name_groups((ROOT / 'data/by-names.md').read_text(encoding='utf-8'))
        for form in forms
    }

    places = json.loads((ROOT / 'data/places.json').read_text(encoding='utf-8'))
    place_forms = defaultdict(set)
    canonical_places = {}
    for raw, place in zip(places, resolve_place_names(places), strict=True):
        if place.get('category') == 'church':
            continue
        forms = place.get('variations', [])
        if forms:
            canonical = raw['variations'][0]
            if canonical.casefold() in GENERIC_BUILDING_NAMES:
                canonical = forms[0]
            canonical_places[canonical.casefold()] = canonical
            other = raw.get('otherName', [])
            if other:
                canonical_places[other[0].casefold()] = other[0]
            for form in forms:
                place_forms[form.casefold()].add(canonical_place_name(raw, form) if form in other else canonical)
    # Preserve each record's first variation as canonical even if another
    # record happens to list that spelling as an alias. Ambiguous aliases are
    # omitted so they do not produce an arbitrary normalization suggestion.
    surnames = {
        form: next(iter(canonicals))
        for form, canonicals in place_forms.items()
        if len(canonicals) == 1 and form not in canonical_places
    }
    surnames.update(canonical_places)
    return given_names, by_names, surnames


def alternatives(values):
    return '|'.join(re.escape(value) for value in sorted(values, key=len, reverse=True))


def name_pattern(given_names, by_names, surnames):
    given = alternatives(given_names)
    by_name = alternatives(by_names)
    surname = alternatives(surnames)
    return re.compile(
        rf'(?<!\w)(?P<given>{given})'
        rf'(?P<middle>(?:\s+(?:{given}))*)'
        rf'(?:\s+(?P<byname>{by_name})(?:\s+\(\s*(?P<byname_variant>[^()\r\n]+?)\s*\))?)?'
        rf'\s+(?P<connector>von|v\.|de)\s+'
        rf'(?P<surname>{surname})(?!\w)',
        re.IGNORECASE,
    )


def suggested_name(match, given_names, by_names, surnames, labels, preserve_rosenberg):
    original_byname = match.group('byname')
    byname = by_names.get(original_byname.casefold()) if original_byname else None
    variant = match.group('byname_variant')
    if original_byname and (not byname or (variant and by_names.get(variant.casefold()) != byname)):
        return match.group(0)
    given = given_names[match.group('given').casefold()]
    middle = match.group('middle')
    middle = ''.join(' ' + given_names[word.casefold()] for word in middle.split())
    surname = surnames[match.group('surname').casefold()]
    if len(surname.split()) > len(match.group('surname').split()):
        return match.group(0)
    if surname.casefold() == 'rosenberg':
        if preserve_rosenberg:
            surname = match.group('surname')
        elif byname == 'Schenk' or (not byname and 'schenk' in labels):
            surname = 'Rossberg'
        elif not byname and 'rosenbach' in labels:
            surname = 'Rosenbach'
    byname_text = f' {byname}' if byname else ''
    return f'{given}{middle}{byname_text} von {surname}'


def collect_files(paths):
    files = set()
    deleted = ROOT / 'data/documents/deleted'
    for path in paths:
        resolved = path.resolve()
        if resolved.is_relative_to(deleted):
            continue
        if path.is_dir():
            files.update(item for item in json_paths(resolved, deleted) if item.is_file())
        elif path.is_file():
            files.add(resolved)
        else:
            print(f'{path}: error: input path does not exist or is not a file/directory')
    return sorted(files)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument(
        'paths', nargs='*', type=Path,
        help='JSON files or directories (default: data/documents and data/books)',
    )
    args = parser.parse_args(argv)
    given_names, by_names, surnames = load_variants()
    pattern = name_pattern(given_names, by_names, surnames)
    findings = 0

    for path in collect_files(args.paths or [ROOT / 'data/documents', ROOT / 'data/books']):
        try:
            document = json.loads(path.read_text(encoding='utf-8'))
        except (OSError, UnicodeError, ValueError) as exc:
            print(f'{path}: error: cannot read JSON: {exc}')
            findings += 1
            continue

        changed = False
        raw_labels = document.get('label', []) if isinstance(document, dict) else []
        if isinstance(raw_labels, str):
            raw_labels = [raw_labels]
        labels = {label.casefold() for label in raw_labels if isinstance(label, str)} if isinstance(raw_labels, list) else set()
        preserve_rosenberg = 'to review' in labels or len(ROSENBERG_FAMILY_LABELS & labels) >= 2

        def visit(value, location):
            nonlocal findings, changed
            if isinstance(value, dict):
                for key, child in value.items():
                    child_location = f'{location}/{key.replace("~", "~0").replace("/", "~1")}'
                    if key == 'english' and isinstance(child, str):
                        def normalize(match):
                            nonlocal findings, changed
                            suggested = suggested_name(match, given_names, by_names, surnames, labels, preserve_rosenberg)
                            original = match.group(0)
                            if original != suggested:
                                print(f'{path}#{child_location}: fixed: {original!r} -> {suggested!r}')
                                findings += 1
                                changed = True
                            return suggested

                        normalized = pattern.sub(normalize, child)

                        def normalize_schenk(match):
                            nonlocal findings, changed
                            original = match.group(0)
                            suggested = re.sub(r'Rosenberg$', 'Rossberg', original, flags=re.IGNORECASE)
                            print(f'{path}#{child_location}: fixed: {original!r} -> {suggested!r}')
                            findings += 1
                            changed = True
                            return suggested

                        if not preserve_rosenberg:
                            normalized = re.sub(r'(?<!\w)Schenk\s+von\s+Rosenberg(?!\w)', normalize_schenk, normalized, flags=re.IGNORECASE)
                        value[key] = normalized
                    else:
                        visit(child, child_location)
            elif isinstance(value, list):
                for index, child in enumerate(value):
                    visit(child, f'{location}/{index}')

        visit(document, '')
        if changed:
            original = path.read_text(encoding='utf-8')
            trailing_newline = original.endswith('\n')
            updated = json.dumps(document, ensure_ascii=False, indent=2)
            if trailing_newline:
                updated += '\n'
            path.write_text(updated, encoding='utf-8')

    print(f'Normalized {findings} English name form(s).')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
