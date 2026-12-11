#!/usr/bin/env python3
"""Find Rosenberg name and seat attestations in active Uissigheim documents.

Examples:
    python3 scripts/uissigheim_attestations.py
    python3 scripts/uissigheim_attestations.py --name Eberhard --details
    python3 scripts/uissigheim_attestations.py --title Waldmannshofen --json
"""

import argparse
from collections import defaultdict
import json
from pathlib import Path
import re

from document_paths import json_paths
from linters.validate_facts import inherited_date_bounds

ROOT = Path(__file__).resolve().parents[1]
ROSENBERG = re.compile(r'^(.+?)\s+von\s+Rosenberg(?=$|[\s,])', re.IGNORECASE)
SEAT = re.compile(r'^(?:zu|zum|gesessen zu|Ganerbe zu)\s+', re.IGNORECASE)
STATUSES = ('fact', 'deceased', 'death', 'mention')


def excluded_prefix_words(root):
    # The repository records by-name variants on comma-separated lines.
    dictionary = (root / 'data/by-names.md').read_text(encoding='utf-8')
    return {
        variant.strip().casefold()
        for line in dictionary.splitlines()
        for variant in line.split('//', 1)[0].split(',')
        if variant.strip()
    } | {'von', 'genannt', 'dictus', 'monachus', 'monch', 'schäck', 'schänck', 'schänckh', 'schenkh'}


def year_bounds(date):
    if date == '9999':
        return None
    try:
        start, end = inherited_date_bounds(date)
    except ValueError:
        return None
    return [start.year, end.year]


def collect(root=ROOT):
    data = root / 'data'
    people = {
        person['id']: person['name']
        for person in json.loads((data / 'people.json').read_text(encoding='utf-8'))
    }
    excluded = excluded_prefix_words(root)
    groups = defaultdict(list)
    seats = defaultdict(list)
    documents = data / 'documents'
    for path in sorted(json_paths(documents, documents / 'deleted')):
        document = json.loads(path.read_text(encoding='utf-8'))
        labels = document.get('label', [])
        if isinstance(labels, str):
            labels = [labels]
        if document.get('deleted') or 'Uissigheim' not in labels:
            continue
        for field in ('facts', 'mention'):
            for index, item in enumerate(document.get(field, [])):
                for key in ('person', 'of'):
                    raw = item.get(key)
                    if not isinstance(raw, str):
                        continue
                    name = people.get(raw, raw)
                    match = ROSENBERG.match(name)
                    if not match:
                        continue
                    prefix = set(match[1].casefold().split())
                    if prefix & excluded:
                        continue
                    date = item.get('date', document.get('date'))
                    status = 'fact'
                    if field == 'mention':
                        status = 'mention'
                    elif item.get('type') == 'death':
                        status = 'death'
                    elif item.get(f'{key}Deceased'):
                        status = 'deceased'
                    record = {
                        'name': name,
                        'id': raw if raw in people else None,
                        'date': date,
                        'years': year_bounds(date),
                        'path': path.relative_to(root).as_posix(),
                        'pointer': f'/{field}/{index}/{key}',
                        'status': status,
                        'titles': item.get(f'{key}Title', []),
                    }
                    if status == 'death':
                        record['death_date'] = {
                            bound: item[bound] for bound in ('diedOn', 'diedBefore') if bound in item
                        }
                    groups[raw if raw in people else name].append(record)
                    for title in record['titles']:
                        if SEAT.match(title):
                            seats[title].append(record)
    return groups, seats


def spans(records):
    result = {}
    for status in STATUSES:
        dates = [record['years'] for record in records
                 if record['status'] == status and record['years'] is not None]
        if dates:
            result[status] = [min(start for start, _ in dates), max(end for _, end in dates)]
    return result


def display_span(bounds):
    start, end = bounds
    return str(start) if start == end else f'{start}–{end}'


def report(groups, query='', details=False, match_name=False):
    result = {}
    for key, records in sorted(groups.items(), key=lambda item: item[0].casefold()):
        labels = (key, records[0]['name']) if match_name else (key,)
        if not any(query in value.casefold() for value in labels):
            continue
        result[key] = {'spans': spans(records), 'count': len(records)}
        if details:
            result[key]['occurrences'] = records
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    filters = parser.add_mutually_exclusive_group()
    filters.add_argument('--name', help='show people matching a name or registry ID')
    filters.add_argument('--title', help='show matching territorial designations')
    parser.add_argument('--details', action='store_true', help='show individual source references')
    parser.add_argument('--json', action='store_true', help='output spans and references as JSON')
    args = parser.parse_args()
    people, seats = collect()
    details = args.details or args.json
    sections = {}
    if args.title is None:
        sections['people'] = report(people, (args.name or '').casefold(), details, match_name=True)
    if args.name is None:
        sections['territorial_titles'] = report(seats, (args.title or '').casefold(), details)
    if args.json:
        print(json.dumps(sections, ensure_ascii=False, indent=2))
        return
    print('Uissigheim document attestations. Unregistered names can cover multiple people.')
    print('Dates describe the records. Fact spans can still contain retrospective references.')
    print('Seat titles are leads for property research.')
    for heading, groups in sections.items():
        print(f'\n{heading.replace("_", " ").upper()}')
        for key, group in groups.items():
            label = key
            if heading == 'people' and key in people and people[key][0]['id']:
                label = f"{people[key][0]['name']} [{key}]"
            descriptions = ', '.join(f'{status} {display_span(bounds)}'
                                     for status, bounds in group['spans'].items())
            print(f"{label}: {descriptions or 'undated'} ({group['count']} occurrences)")
            for record in group.get('occurrences', []):
                titles = ', '.join(record['titles'])
                reference = f"{record['path']}#{record['pointer']}"
                death = ', '.join(f'{key} {date}' for key, date in record.get('death_date', {}).items())
                context = ', '.join(filter(None, (titles, death)))
                print(f"  {record['date'] or 'undated'} {reference} · {record['status']} {context}".rstrip())


if __name__ == '__main__':
    main()
