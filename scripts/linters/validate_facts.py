#!/usr/bin/env python3
"""Check typed facts and guesses.

Examples:
    python3 scripts/linters/validate_facts.py
    python3 scripts/linters/validate_facts.py data/documents/1397-04-29.json
    python3 scripts/linters/validate_facts.py data/books data/notes

The source assertion schema is in specs/json-formats.md. This script does
not verify source support or historical identity and does not build a graph.
Every assertion must be typed. Books and notes require explicit historical dates.
"""

import argparse
from collections import Counter
from dataclasses import dataclass
from datetime import date
import json
from pathlib import Path
import re
import sys
SCRIPTS_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS_ROOT))
from document_paths import json_paths
from given_names import name_groups
from place_names import canonical_place_name, resolve_place_names

ROOT = SCRIPTS_ROOT.parent
RELATIONS = frozenset({'parent', 'sibling', 'spouse', 'kin'})
TYPES = RELATIONS | {'title', 'death', 'generic', 'estate'}
ESTATE_CHOICES = {
    'estateType': ('acquired', 'sold', 'kept'),
    'propertyType': ('house', 'castle', 'settlement', 'land', 'building', 'estate', 'tithe', 'rent',
                     'jurisdiction', 'patronage', 'office', 'right', 'other', 'unknown'),
    'tenure': ('fief', 'allodial', 'other', 'unknown'),
}
MISSING = object()
DATE_PATTERN = re.compile(r'[0-9]{1,4}(?:-[0-9]{2}(?:-[0-9]{2})?)?\Z')


@dataclass(frozen=True, order=True)
class Diagnostic:
    location: str
    severity: str
    message: str

    def __str__(self):
        return f'{self.location}: {self.severity}: {self.message}'


def date_bounds(value):
    """Validate ISO precision and return comparison bounds without changing it."""
    if not isinstance(value, str) or not DATE_PATTERN.fullmatch(value):
        raise ValueError('expected a year (1–4 digits), YYYY-MM, or YYYY-MM-DD')
    parts = [int(part) for part in value.split('-')]
    year, month, day = (parts + [1, 1])[:3]
    start = date(year, month, day)
    if len(parts) == 1:
        end = date(year, 12, 31)
    elif len(parts) == 2:
        import calendar
        end = date(year, month, calendar.monthrange(year, month)[1])
    else:
        end = start
    return start, end


def inherited_date_bounds(value):
    """Also accept existing document intervals, without inventing a single day."""
    if isinstance(value, str):
        if re.fullmatch(r'(?:\d{3}X|\d{2}XX)', value):
            first, last = int(value.replace('X', '0')), int(value.replace('X', '9'))
            return date(first, 1, 1), date(last, 12, 31)
        if '/' in value:
            endpoints = value.split('/')
        elif '--' in value:
            endpoints = value.split('--')
        elif re.fullmatch(r'[0-9]{4}-[0-9]{4}', value):
            endpoints = value.split('-')
        else:
            return date_bounds(value)
        if len(endpoints) != 2:
            raise ValueError('expected two interval endpoints')
        start, _ = date_bounds(endpoints[0])
        _, end = date_bounds(endpoints[1])
        if start > end:
            raise ValueError('interval starts after it ends')
        return start, end
    return date_bounds(value)


class Validator:
    def __init__(self, strict_migration=False, root=ROOT):
        self.strict_migration = strict_migration
        self.root = Path(root)
        self.diagnostics = []
        self.counts = Counter()
        self.person_ids = set()
        self.person_names = set()
        self.people_by_id = {}
        self.people_by_name = {}
        self.given_name_variants = {}
        self.given_name_genders = {}
        self.particle_variants = set()
        self.place_name_variants = {}
        self.place_ids = set()
        self.load_name_variants()

    def report(self, location, message, severity='error'):
        location = str(location)
        repository_prefix = str(self.root.resolve()) + '/'
        if location.startswith(repository_prefix):
            location = '/' + location[len(repository_prefix):]
        self.diagnostics.append(Diagnostic(location, severity, message))

    def read_json(self, path):
        try:
            return json.loads(path.read_text(encoding='utf-8'))
        except (OSError, UnicodeError, ValueError) as exc:
            self.report(path, f'cannot read JSON: {exc}')
            return MISSING

    @staticmethod
    def nonblank(value):
        return isinstance(value, str) and bool(value.strip())

    def load_name_variants(self):
        names_path = self.root / 'data/names.md'
        try:
            for forms, gender in name_groups(names_path.read_text(encoding='utf-8')):
                for form in forms:
                    self.given_name_variants[form.casefold()] = forms[0]
                    if gender:
                        self.given_name_genders.setdefault(form.casefold(), set()).add(gender)
            particles_path = self.root / 'data/nobiliary_particles.md'
            self.particle_variants = {
                form.strip().casefold()
                for line in particles_path.read_text(encoding='utf-8').splitlines()
                for form in line.split(',')
                if form.strip()
            }
            by_names_path = self.root / 'data/by-names.md'
            if by_names_path.exists():
                self.by_name_variants = {
                    form.strip().casefold()
                    for line in by_names_path.read_text(encoding='utf-8').splitlines()
                    for form in line.split('//', 1)[0].split(',')
                    if form.strip()
                }
            places = json.loads((self.root / 'data/places.json').read_text(encoding='utf-8'))
            for place in resolve_place_names(places):
                self.place_ids.add(place.get('id'))
                variations = place.get('variations', [])
                if variations:
                    for form in variations:
                        self.place_name_variants[form.casefold()] = canonical_place_name(place, form)
        except (OSError, UnicodeError, ValueError, KeyError) as exc:
            self.report(names_path, f'cannot load name/place variations: {exc}')

    def load_people(self, path):
        people = self.read_json(path)
        if people is MISSING:
            return
        if not isinstance(people, list):
            self.report(path, 'person registry must be an array')
            return
        for index, person in enumerate(people):
            loc = f'{path}#/{index}'
            if not isinstance(person, dict):
                self.report(loc, 'person record must be an object')
                continue
            for field in sorted(set(person) - {'id', 'name', 'title'}):
                self.report(loc + '/' + field, 'confirmed people support id, name, and optional title; calculated data belongs in tree.json')
            if 'id' not in person:
                self.report(loc + '/id', 'confirmed people require an ID')
            name = person.get('name')
            if not self.nonblank(name):
                self.report(loc + '/name', 'expected a non-empty name string')
            else:
                self.person_names.add(name)
            if 'id' in person:
                person_id = person['id']
                if not self.nonblank(person_id):
                    self.report(loc + '/id', 'expected a non-empty ID string')
                elif person_id in self.person_ids:
                    self.report(loc + '/id', f'duplicate person ID {person_id!r}')
                else:
                    self.person_ids.add(person_id)
                    if self.nonblank(name):
                        self.people_by_id[person_id] = name
                        titles = person.get('title', [])
                        if isinstance(titles, list):
                            self.people_by_name.setdefault(name.casefold(), []).append((person_id, {str(title).strip().casefold() for title in titles if self.nonblank(title)}))
        for collision in sorted(self.person_ids & self.person_names):
            self.report(path, f'person ID collides with full name {collision!r}')

    def gender(self, person):
        if not self.nonblank(person):
            return None
        name = self.people_by_id.get(person, person)
        genders = self.given_name_genders.get(name.split()[0].casefold(), set())
        return next(iter(genders)) if len(genders) == 1 else None

    def has_particle_name_shape(self, value):
        if not self.particle_variants:
            return False
        particles = '|'.join(
            re.escape(item) for item in sorted(self.particle_variants, key=len, reverse=True)
        )
        return bool(re.fullmatch(
            rf'\S+(?:\s+\S+)*\s+(?:{particles})\s+\S+(?:\s+\S+)*',
            value,
            re.IGNORECASE,
        ))

    def has_multiple_given_names(self, value):
        parts = value.split()
        return len(parts) >= 3 and all(
            part.casefold() in self.given_name_variants for part in parts[:-1]
        )

    def check_date(self, value, location, inherited=False):
        if value is MISSING:
            self.report(location, 'missing historical date; supply a valid historical date')
        elif value is None:
            self.report(location, 'null dates are not supported; omit unnecessary date fields or supply a valid historical date')
        else:
            try:
                (inherited_date_bounds if inherited else date_bounds)(value)
            except ValueError as exc:
                self.report(location, f'invalid date {value!r}: {exc}')
            else:
                year = value.split('-', 1)[0] if isinstance(value, str) else ''
                if year.startswith('0'):
                    self.report(location, f'date year {year!r} starts with 0', 'warning')

    def check_person(self, value, location):
        if not self.nonblank(value):
            self.report(location, 'expected a non-empty person ID or name string')
        elif value not in self.person_ids:
            if '_' in value:
                self.report(location, f'unknown person ID {value!r}; IDs must exist in people.json', 'warning')
                return
            valid_shape = (
                re.fullmatch(r'\S+(?:\s+\S+)?', value)
                or self.has_particle_name_shape(value)
                or self.has_multiple_given_names(value)
                or (len(value.split()) >= 3 and value.split()[1].casefold() in getattr(self, 'by_name_variants', set())
                    and value.split()[2].casefold() in {'von', 'zu'} and len(value.split()) >= 4)
                or value in self.person_names
            )
            if not valid_shape:
                self.report(
                    location,
                    'person name must be a name, a name followed by a surname, or a name followed by "von" and a surname; '
                    'move additional designations to personTitle/ofTitle, or leave the name for manual review and verification',
                )
                return
            parts = value.split()
            canonical_parts = parts.copy()
            has_name_variation = False
            von_index = next((index for index, part in enumerate(parts) if part.casefold() == 'von'), None)
            for index in range(von_index if von_index is not None else 1):
                canonical = self.given_name_variants.get(parts[index].casefold())
                if canonical and parts[index] != canonical:
                    canonical_parts[index] = canonical
                    has_name_variation = True
            surname_parts = parts[von_index + 1:] if von_index is not None else parts[1:]
            if surname_parts:
                surname = ' '.join(surname_parts)
                surname_canonical = self.place_name_variants.get(surname.casefold())
                if surname_canonical and surname != surname_canonical:
                    canonical_parts[von_index + 1 if 'von' in [part.casefold() for part in parts] else 1:] = surname_canonical.split()
                    has_name_variation = True
            if has_name_variation:
                self.report(location, f'name {value!r} uses a variation; canonical form is {" ".join(canonical_parts)!r} (data/names.md and/or data/places.json)', 'warning' if canonical_parts[0] == parts[0] and surname_parts == canonical_parts[von_index + 1 if von_index is not None else 1:] else 'error')

    def canonical_person_name(self, value):
        """Return an unambiguous canonical name, preserving IDs and titles."""
        if not self.nonblank(value) or value in self.person_ids or '_' in value:
            return value
        parts = value.split()
        von_index = next((index for index, part in enumerate(parts) if part.casefold() == 'von'), None)
        given_end = von_index if von_index is not None else min(1, len(parts))
        for index in range(given_end):
            parts[index] = self.given_name_variants.get(parts[index].casefold(), parts[index])
        surname_start = von_index + 1 if von_index is not None else 1
        if surname_start < len(parts):
            surname = ' '.join(parts[surname_start:])
            canonical = self.place_name_variants.get(surname.casefold())
            if canonical:
                parts[surname_start:] = canonical.split()
        return ' '.join(parts)

    def resolve_person_title(self, name, titles):
        """Resolve a same-name registry person only when a title distinguishes them."""
        if not self.nonblank(name) or name in self.person_ids or not isinstance(titles, list):
            return name
        supplied = {title.strip().casefold() for title in titles if self.nonblank(title)}
        if not supplied:
            return name
        matches = [person_id for person_id, known in self.people_by_name.get(name.casefold(), [])
                   if known & supplied]
        return matches[0] if len(matches) == 1 else name

    def check_titles(self, value, location):
        if not isinstance(value, list) or not value:
            self.report(location, 'expected a non-empty array of unique non-empty title strings; omit absent titles')
            return
        seen = set()
        for index, item in enumerate(value):
            if not self.nonblank(item):
                self.report(f'{location}/{index}', 'expected a non-empty title string')
            elif item in seen:
                self.report(f'{location}/{index}', f'duplicate title {item!r}')
            else:
                seen.add(item)

    def check_text_person_references(self, text, location):
        self.check_unbracketed_person_ids(text, location)
        for match in re.finditer(r'\[([^\[\]]+)\]', text):
            person_id = match.group(1)
            name = self.people_by_id.get(person_id)
            if not name:
                continue
            given, *rest = name.split()
            canonical = self.given_name_variants.get(given.casefold(), given).casefold()
            variants = {given.casefold()} | {
                form for form, standard in self.given_name_variants.items()
                if standard.casefold() == canonical
            }
            suffix = r'\s+'.join(re.escape(part) for part in rest)
            for variant in variants:
                pattern = r'(?<!\w)' + re.escape(variant)
                if suffix:
                    pattern += r'\s+' + suffix
                if re.search(pattern + r'\s*$', text[:match.start()], re.IGNORECASE):
                    self.report(location, f'person name duplicates [{person_id}]; use the bracketed ID alone')
                    break

    def check_unbracketed_person_ids(self, text, location):
        if not self.person_ids:
            return
        ids = '|'.join(re.escape(person_id) for person_id in sorted(self.person_ids, key=lambda value: (-len(value), value)))
        for match in re.finditer(r'(?<!\w)(?:' + ids + r')(?!\w)', text):
            if text[match.start() - 1:match.start()] != '[' or text[match.end():match.end() + 1] != ']':
                self.report(location, f'person ID {match.group()!r} in prose must be enclosed in square brackets')

    def check_estate(self, fact, location):
        for field, choices in ESTATE_CHOICES.items():
            if field in fact and fact[field] not in choices:
                self.report(f'{location}/{field}', f'expected one of: {", ".join(choices)}')
        places = fact.get('placeIds', MISSING)
        if places is not MISSING:
            if (not isinstance(places, list) or not places
                    or not all(self.nonblank(item) for item in places) or len(set(places)) != len(places)):
                self.report(location + '/placeIds', 'expected a non-empty array of unique place IDs')
            else:
                for place in places:
                    if place not in self.place_ids:
                        self.report(location + '/placeIds', f'unknown place ID {place!r}; IDs must exist in places.json')
        if 'description' in fact:
            if not self.nonblank(fact['description']):
                self.report(location + '/description', 'expected a non-empty description string')
            else:
                self.check_text_person_references(fact['description'], location + '/description')
        elif fact.get('propertyType') in ('right', 'other') or fact.get('tenure') == 'other':
            self.report(location + '/description', "required for propertyType 'right' or 'other' and tenure 'other'")

    def check_fact(self, fact, location, require_date, explicit_date_required,
                   inherited, document_source=False, guess=False):
        self.counts['guesses' if guess else 'facts'] += 1
        if not isinstance(fact, dict):
            self.report(location, 'fact or guess must be a typed object')
            return
        typed = 'type' in fact
        if not typed:
            self.report(location + '/type', 'required field is missing; use a supported typed object')
            return
        if not guess:
            self.counts['typed'] += 1
        if typed:
            kind = fact['type']
            if not isinstance(kind, str) or kind not in TYPES:
                self.report(location + '/type', f'unsupported type {kind!r}; allowed: {", ".join(sorted(TYPES))}')
                return
            allowed = {'type', 'person', 'date', 'personTitle'}
            required = {'person'}
            if kind in RELATIONS:
                allowed |= {'of', 'ofTitle', 'personDeceased', 'ofDeceased'}
                required.add('of')
            elif kind == 'title':
                allowed.add('personDeceased')
                required.add('personTitle')
            elif kind == 'death':
                allowed |= {'diedOn', 'diedBefore', 'circumstances'}
                death_fields = {'diedOn', 'diedBefore'} & set(fact)
                if len(death_fields) != 1:
                    self.report(location, "death facts require exactly one of 'diedOn' or 'diedBefore'")
                for field in ('diedOn', 'diedBefore'):
                    if field in fact:
                        self.check_date(fact[field], location + '/' + field)
                if 'circumstances' in fact and not self.nonblank(fact['circumstances']):
                    self.report(location + '/circumstances', 'expected a non-empty circumstances string')
            if kind in ('generic', 'estate'):
                allowed |= {'personDeceased', 'subject'}
                required.discard('person')
                if ('person' in fact) == ('subject' in fact):
                    self.report(location, f'{kind} facts require exactly one of person or subject')
                if 'subject' in fact:
                    allowed -= {'personTitle', 'personDeceased'}
                    if not self.nonblank(fact['subject']):
                        self.report(location + '/subject', 'expected a non-empty non-person subject string')
            if kind == 'generic':
                allowed.add('content')
                required.add('content')
                if 'content' in fact:
                    if not self.nonblank(fact['content']):
                        self.report(location + '/content', 'expected a non-empty content string')
                    else:
                        self.check_text_person_references(fact['content'], location + '/content')
            if kind == 'estate':
                allowed |= {'placeIds', 'description', *ESTATE_CHOICES}
                required |= {'placeIds', *ESTATE_CHOICES}
                self.check_estate(fact, location)
            if kind == 'kin':
                allowed.add('term')
                required.add('term')
            for field in sorted(set(fact) - allowed):
                self.report(location + '/' + field, f'field is not supported for {kind!r}')
            for field in sorted(required - set(fact)):
                self.report(location + '/' + field, 'required field is missing')
            for field in ('person', 'of'):
                if field in fact and field in allowed:
                    self.check_person(fact[field], location + '/' + field)
            for field in ('personTitle', 'ofTitle'):
                if field in fact and field in allowed:
                    self.check_titles(fact[field], location + '/' + field)
            for field in ('personDeceased', 'ofDeceased'):
                if field in fact and (field not in allowed or fact[field] is not True):
                    self.report(location + '/' + field, 'expected true when the source identifies this participant as deceased; otherwise omit the field')
            if kind == 'kin' and 'term' in fact and not self.nonblank(fact['term']):
                self.report(location + '/term', 'expected a non-empty kinship term string')
        if 'date' in fact:
            if document_source and inherited is not MISSING and fact['date'] == inherited:
                self.report(
                    location + '/date',
                    'redundant document date; omit this field to inherit the enclosing document or entry date',
                )
            self.check_date(fact['date'], location + '/date')
        elif require_date or explicit_date_required:
            self.report(location + '/date', 'books/notes facts and guesses require an explicit historical date')
        else:
            self.check_date(inherited, location + '/date (inherited)', inherited=True)

    def validate_file(self, path):
        document = self.read_json(path)
        if document is MISSING:
            return
        self.counts['files'] += 1
        # Generated tree data is validated by family_graph.export, not as
        # source assertions; its view names include facts and guesses.
        if path.name == 'people.json' and isinstance(document, list):
            return
        if path.resolve() == (self.root / 'data/tree.json').resolve():
            return
        is_book = 'books' in path.parts or (isinstance(document, dict) and 'book' in document)
        is_document = 'documents' in path.parts
        require_date = is_book or 'notes' in path.parts
        explicit_date_required = is_book or ('notes' in path.parts and self.strict_migration)

        def visit(value, location, inherited=MISSING):
            if isinstance(value, dict):
                current_date = value.get('date', inherited) if not require_date else MISSING
                for key in sorted(value):
                    child = value[key]
                    loc = location + '/' + key.replace('~', '~0').replace('/', '~1')
                    if key in ('facts', 'guesses'):
                        if not isinstance(child, list):
                            self.report(loc, f'{key} must be an array')
                        else:
                            for index, fact in enumerate(child):
                                self.check_fact(
                                    fact, f'{loc}/{index}', require_date,
                                    explicit_date_required, current_date,
                                    document_source=is_document,
                                    guess=key == 'guesses',
                                )
                    elif key == 'english' and isinstance(child, str):
                        self.check_unbracketed_person_ids(child, loc)
                    else:
                        visit(child, loc, current_date)
            elif isinstance(value, list):
                for index, child in enumerate(value):
                    visit(child, f'{location}/{index}', inherited)
        visit(document, f'{path}#')


def collect_paths(paths, validator):
    files = set()
    deleted = validator.root.resolve() / 'data/documents/deleted'
    for path in paths:
        resolved = path.resolve()
        if resolved.is_relative_to(deleted):
            continue
        if path.is_dir():
            files.update(item for item in json_paths(resolved, deleted) if item.is_file())
        elif path.is_file():
            files.add(resolved)
        else:
            validator.report(path, 'input path does not exist or is not a regular file/directory')
    return sorted(files)


def clean_facts(path, validator):
    if path.resolve() == (validator.root / 'data/tree.json').resolve():
        return
    original = path.read_text(encoding='utf-8')
    document = json.loads(original)
    sort_document_titles = 'documents' in path.resolve().parts

    def remove_redundant_titles(value, inherited):
        def attested(fact, date_value):
            for role in ('person', 'of'):
                if isinstance(fact.get(role), str) and fact.get(role + 'Title'):
                    yield (fact[role], date_value, bool(fact.get(role + 'Deceased'))), fact[role + 'Title']

        def effective(fact):
            return fact.get('date', inherited)

        for field, sources in (('facts', ('facts',)), ('guesses', ('facts', 'guesses'))):
            items = value.get(field)
            if not isinstance(items, list):
                continue
            covered = {}
            for source in sources:
                for fact in value.get(source) if isinstance(value.get(source), list) else []:
                    if isinstance(fact, dict) and fact.get('type') != 'title':
                        for key, titles in attested(fact, effective(fact)):
                            covered.setdefault(key, set()).update(titles)
            kept = []
            for fact in items:
                if (isinstance(fact, dict) and fact.get('type') == 'title'
                        and isinstance(fact.get('person'), str)
                        and isinstance(fact.get('personTitle'), list)
                        and set(fact['personTitle']) <= covered.get(
                            (fact['person'], effective(fact), bool(fact.get('personDeceased'))), set())):
                    print(f'{path}#/{field}: removed redundant title fact: {fact["person"]!r} {fact["personTitle"]!r}')
                    continue
                kept.append(fact)
            if len(kept) != len(items):
                value[field] = kept
                if not kept:
                    del value[field]

    def clean(value, inherited=None):
        if isinstance(value, dict):
            inherited = value.get('date', inherited)
            remove_redundant_titles(value, inherited)
            if sort_document_titles and isinstance(value.get('mention'), list):
                for mention in value['mention']:
                    if isinstance(mention, dict):
                        titles = mention.get('personTitle')
                        if isinstance(titles, list) and all(isinstance(title, str) for title in titles):
                            mention['personTitle'] = sorted(titles)
                        if isinstance(mention.get('person'), str):
                            original = mention['person']
                            resolved = validator.resolve_person_title(original, mention.get('personTitle'))
                            if resolved != original:
                                mention['person'] = resolved
            if value.get('facts') == []:
                del value['facts']
            for field in ('facts', 'guesses'):
                for fact in value.get(field, []) if isinstance(value.get(field), list) else []:
                    if isinstance(fact, dict):
                        if (fact.get('date') == inherited and inherited is not MISSING
                                and 'date' in fact):
                            del fact['date']
                            print(f'{path}#/{field}: removed redundant fact date')
                        if sort_document_titles:
                            for title_field in ('personTitle', 'ofTitle'):
                                titles = fact.get(title_field)
                                if isinstance(titles, list) and all(isinstance(title, str) for title in titles):
                                    fact[title_field] = sorted(titles)
                        for participant in ('person', 'of'):
                            name = fact.get(participant)
                            title_field = participant + 'Title'
                            resolved = validator.resolve_person_title(name, fact.get(title_field))
                            if resolved != name:
                                fact[participant] = resolved
                                print(f'{path}#/{field}/{participant}: title match: {name!r} -> {resolved!r}')
                                name = resolved
                            canonical_name = validator.canonical_person_name(name)
                            if canonical_name != name:
                                fact[participant] = canonical_name
                                print(f'{path}#/{field}/{participant}: fixed: {name!r} -> {canonical_name!r}')
                        if (fact.get('type') in ('spouse', 'sibling')
                                and validator.gender(fact.get('person')) == 'woman'
                                and validator.gender(fact.get('of')) == 'man'):
                            # Move all participant-specific fields, including optional
                            # fields present on only one side, with their participant.
                            fields = list(fact)
                            swapped = {}
                            for key in fields:
                                if key == 'person' or re.match(r'^person[A-Z]', key):
                                    swapped['of' + key[6:]] = fact.pop(key)
                                elif key == 'of' or re.match(r'^of[A-Z]', key):
                                    swapped['person' + key[2:]] = fact.pop(key)
                            fact.update(swapped)
                        order = ('subject', 'person', 'personTitle', 'personDeceased', 'type', 'of', 'ofTitle', 'ofDeceased')
                        reordered = {key: fact[key] for key in order if key in fact}
                        reordered.update((key, item) for key, item in fact.items() if key not in reordered and key != 'date')
                        if 'date' in fact:
                            reordered['date'] = fact['date']
                        fact.clear()
                        fact.update(reordered)
            for child in value.values():
                clean(child, inherited)
        elif isinstance(value, list):
            for child in value:
                clean(child, inherited)

    canonical = json.dumps(document, ensure_ascii=False, indent=2) + ('\n' if original.endswith('\n') else '')
    clean(document)
    updated = json.dumps(document, ensure_ascii=False, indent=2) + '\n'
    if updated != canonical:
        if original != canonical:
            validator.report(path, 'cannot clean facts in nonstandard JSON formatting')
        else:
            path.write_text(updated.rstrip('\n') + ('\n' if original.endswith('\n') else ''), encoding='utf-8')


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('paths', nargs='*', type=Path, help='JSON files or directories (default: repository data/)')
    parser.add_argument('--people', type=Path, default=ROOT / 'data/people.json', help='person registry JSON')
    parser.add_argument('--strict-migration', action='store_true', help='compatibility option; all facts and guesses already require typed objects and historical dates')
    args = parser.parse_args(argv)
    validator = Validator(args.strict_migration)
    validator.load_people(args.people.resolve())
    # Skip unreadable inputs; the schema validator reports them.
    paths = [path for path in collect_paths(args.paths or [ROOT / 'data'], validator)
             if validator.read_json(path) is not MISSING]
    for path in paths:
        clean_facts(path, validator)
        validator.validate_file(path)
    for diagnostic in sorted(validator.diagnostics):
        print(diagnostic)
    errors = sum(item.severity == 'error' for item in validator.diagnostics)
    warnings = len(validator.diagnostics) - errors
    c = validator.counts
    print(f'Checked {c["files"]} files, {c["facts"]} facts ({c["typed"]} typed), {c["guesses"]} guesses: {errors} errors, {warnings} warnings.')
    return 1 if errors else 0


if __name__ == '__main__':
    raise SystemExit(main())
