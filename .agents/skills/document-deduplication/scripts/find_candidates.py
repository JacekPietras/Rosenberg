#!/usr/bin/env python3
"""Read-only, approximate candidate discovery; scores do not establish identity."""
import argparse
import calendar
import collections
import datetime as dt
import itertools
import json
import math
from pathlib import Path
import re
import unicodedata

ROOT = Path(__file__).resolve().parents[4]
WORDS = re.compile(r'[^\W\d_]{4,}', re.UNICODE)
FIELDS = ('german', 'latin', 'english', 'summary', 'abstract')
REQUIRED_LABEL = 'Uissigheim'


def has_required_label(record):
    labels = record.get('label')
    if isinstance(labels, str):
        labels = [labels]
    return isinstance(labels, list) and REQUIRED_LABEL in labels


def endpoint(value, end=False):
    m = re.fullmatch(r'(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?', value)
    if not m:
        return None
    year, month, day = m.groups()
    year = int(year)
    if not year or year == 9999:
        return None
    month = int(month or (12 if end else 1))
    try:
        day = int(day or (calendar.monthrange(year, month)[1] if end else 1))
        return dt.date(year, month, day).toordinal()
    except ValueError:
        return None


def interval(value):
    if not isinstance(value, str) or value == '9999':
        return None
    if len(value) == 4 and re.fullmatch(r'\d{1,3}X{1,3}', value):
        parts = [value.replace('X', '0'), value.replace('X', '9')]
    elif re.fullmatch(r'\d{4}-\d{4}', value):
        parts = value.split('-')
    else:
        parts = re.split(r'/|--', value)
    if len(parts) == 1:
        parts *= 2
    if len(parts) != 2:
        return None
    a, b = endpoint(parts[0]), endpoint(parts[1], True)
    return (a, b) if a and b and a <= b else None


def tokens(record):
    texts = [str(record.get('place', ''))]
    for entry in record.get('entries', []):
        texts.extend(str(entry.get(field, '')) for field in FIELDS)
    text = unicodedata.normalize('NFKD', ' '.join(texts).casefold().replace('ß', 'ss'))
    text = ''.join(c for c in text if not unicodedata.combining(c))
    return set(WORDS.findall(text))


def person_names(record, registry):
    names = set()
    for array, fields in (('facts', ('person', 'of')), ('guesses', ('person', 'of')), ('mention', ('person',))):
        items = record.get(array)
        if not isinstance(items, list):
            continue
        for item in items:
            if not isinstance(item, dict):
                continue
            for field in fields:
                value = item.get(field)
                if isinstance(value, str) and value.strip():
                    name = registry.get(value, value)
                    names.add(unicodedata.normalize('NFC', ' '.join(name.split())).lower())
    return names


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--directory', type=Path, default=ROOT / 'data/documents')
    parser.add_argument('--file', help='Only pairs involving this filename')
    parser.add_argument('--year', type=int, help='Only pairs whose date intersection includes this year')
    parser.add_argument('--offset', type=int, default=0)
    parser.add_argument('--limit', type=int, default=50)
    args = parser.parse_args()
    if args.offset < 0 or args.limit < 1:
        parser.error('offset must be nonnegative and limit positive')
    if not args.directory.is_dir():
        parser.error(f'Not a directory: {args.directory}')
    try:
        people = json.loads((ROOT / 'data/people.json').read_text(encoding='utf-8'))
        registry = {person['id']: person['name'] for person in people}
    except (OSError, ValueError, KeyError, TypeError) as exc:
        parser.exit(1, f'Could not load person registry: {exc}\n')
    records, inverted, skipped = {}, collections.defaultdict(list), []
    unreadable = {}
    for path in sorted(args.directory.glob('*.json')):
        try:
            record = json.loads(path.read_text(encoding='utf-8'))
            if not isinstance(record, dict):
                raise ValueError('expected a JSON object')
            if record.get('deleted') is True or not has_required_label(record):
                continue
            entries = record.get('entries', [])
            if not isinstance(entries, list) or any(not isinstance(entry, dict) for entry in entries):
                raise ValueError('expected entries to be an array of objects')
            dates = interval(record.get('date'))
            if dates is None:
                skipped.append(path.name)
                continue
            words = tokens(record)
            records[path.name] = (record['date'], dates, person_names(record, registry))
            for word in words:
                inverted[word].append(path.name)
        except (OSError, ValueError) as exc:
            unreadable[path.name] = str(exc)
    if unreadable:
        print(f'Skipped unreadable/malformed: {len(unreadable)}')
        for name, error in unreadable.items():
            print(f'  {name}: {error}')
    if args.file and args.file not in records:
        raise SystemExit(f'File is missing, inactive, not labeled {REQUIRED_LABEL}, or could not be indexed: {args.file}')
    if args.year:
        try:
            requested = (dt.date(args.year, 1, 1).toordinal(), dt.date(args.year, 12, 31).toordinal())
        except ValueError:
            parser.error('year must be between 1 and 9999')
    scores = collections.defaultdict(float)
    shared = collections.defaultdict(list)
    n = len(records)
    # Accumulate weights in a fixed order so separate page requests agree.
    for word in sorted(inverted):
        names = inverted[word]
        # Common vocabulary contributes little and creates huge candidate sets.
        if len(names) > max(30, n * 0.03):
            continue
        weight = math.log((n + 1) / (len(names) + 1))
        if args.file:
            pairs = ((args.file, name) for name in names if name != args.file) if args.file in names else ()
        else:
            pairs = itertools.combinations(names, 2)
        for left, right in pairs:
            left, right = sorted((left, right))
            a, b = records[left][1], records[right][1]
            lo, hi = max(a[0], b[0]), min(a[1], b[1])
            if lo > hi or (args.year and (hi < requested[0] or lo > requested[1])):
                continue
            if records[left][2].isdisjoint(records[right][2]):
                continue
            key = left, right
            scores[key] += weight
            shared[key].append((weight, word))
    ranked = sorted(((-score, pair) for pair, score in scores.items() if len(shared[pair]) >= 2))
    print(f'Candidates: {len(ranked)}; dated records: {n}; skipped undated/unsupported: {len(skipped)}')
    if skipped:
        print('Skipped: ' + ', '.join(skipped))
    print('Scores are discovery hints, not identity probabilities; missing pairs are not proof of distinct documents.')
    for negscore, pair in ranked[args.offset:args.offset + args.limit]:
        reasons = ', '.join(word for _, word in sorted(shared[pair], reverse=True)[:8])
        print(f'{-negscore:.1f}\t{pair[0]} ({records[pair[0]][0]})\t{pair[1]} ({records[pair[1]][0]})\t{reasons}')


if __name__ == '__main__':
    main()
