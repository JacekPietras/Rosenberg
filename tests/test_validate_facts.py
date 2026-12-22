"""Checks for the typed fact validator; all fixtures are synthetic."""
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
SCRIPT = Path(__file__).resolve().parents[1] / 'scripts/linters/validate_facts.py'
spec = importlib.util.spec_from_file_location('validate_facts', SCRIPT)
facts = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = facts
spec.loader.exec_module(facts)


class FactValidatorTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def write(self, relative, value):
        path = self.root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(value), encoding='utf-8')
        return path

    def check(self, value, relative='documents/test.json', strict=False):
        validator = facts.Validator(strict)
        validator.person_ids.add('known_id')
        validator.validate_file(self.write(relative, value))
        return validator

    def errors(self, validator):
        return [item for item in validator.diagnostics if item.severity == 'error']

    def document(self, *items, date='1395-04-12'):
        return {'date': date, 'entries': [{'facts': list(items)}]}

    def parent(self, **extra):
        return {'type': 'parent', 'person': 'known_id', 'of': 'Arnold von Rosenberg', **extra}

    def test_estate_facts(self):
        estate = {'type': 'estate', 'person': 'known_id', 'placeIds': ['uissigheim'],
                  'estateType': 'sold', 'propertyType': 'rent', 'tenure': 'unknown'}
        family = {key: value for key, value in estate.items() if key != 'person'}
        self.assertEqual([], self.errors(self.check(self.document(estate, {**family, 'subject': 'The family'}))))
        invalid = [{'placeIds': ['nowhere']}, {'placeIds': []}, {'estateType': 'lost'}, {'propertyType': 'horse'},
                   {'tenure': 'loan'}, {'propertyType': 'right'}, {'tenure': 'other'}, {'subject': 'The family'},
                   {'content': 'sold it.'}]
        for change in invalid:
            with self.subTest(change=change):
                self.assertTrue(self.errors(self.check(self.document({**estate, **change}))))
        for field in ('placeIds', 'estateType', 'propertyType', 'tenure'):
            with self.subTest(missing=field):
                partial = {key: value for key, value in estate.items() if key != field}
                self.assertTrue(self.errors(self.check(self.document(partial))))

    def test_cleanup_orders_mixed_gender_symmetric_relations(self):
        validator = facts.Validator()
        validator.given_name_genders = {'anna': {'woman'}, 'arnold': {'man'}, 'unknown': {'man', 'woman'}}
        validator.people_by_id = {'man_id': 'Arnold von Rosenberg'}
        relation = {'type': 'spouse', 'person': 'Anna', 'personTitle': ['Frau'],
                    'personDeceased': True, 'of': 'man_id', 'ofTitle': ['Ritter'],
                    'ofExtra': 'associated', 'date': '1395'}
        sibling = {'type': 'sibling', 'person': 'Anna', 'of': 'Arnold'}
        parent = {'type': 'parent', 'person': 'Anna', 'of': 'Arnold'}
        uncertain = {'type': 'sibling', 'person': 'Anna', 'of': 'Unknown'}
        path = self.write('documents/test.json', {'facts': [relation, parent, uncertain], 'guesses': [sibling]})
        path.write_text(json.dumps(json.loads(path.read_text()), ensure_ascii=False, indent=2) + '\n')
        facts.clean_facts(path, validator)
        result = json.loads(path.read_text())
        self.assertEqual({'type': 'spouse', 'person': 'man_id', 'personTitle': ['Ritter'],
                          'personExtra': 'associated', 'of': 'Anna', 'ofTitle': ['Frau'],
                          'ofDeceased': True, 'date': '1395'}, result['facts'][0])
        self.assertEqual(parent, result['facts'][1])
        self.assertEqual(uncertain, result['facts'][2])
        self.assertEqual({'type': 'sibling', 'person': 'Arnold', 'of': 'Anna'}, result['guesses'][0])
        self.assertEqual([], validator.diagnostics)
        first = path.read_text()
        facts.clean_facts(path, validator)
        self.assertEqual(first, path.read_text())

    def test_cleanup_removes_title_facts_duplicated_by_other_facts(self):
        validator = facts.Validator()
        validator.people_by_id = {}
        titled = {'type': 'parent', 'person': 'Anna', 'personTitle': ['Frau'],
                  'of': 'Arnold', 'ofTitle': ['Ritter', 'Vogt']}
        redundant = [
            {'type': 'title', 'person': 'Anna', 'personTitle': ['Frau'], 'date': '1395-04-12'},
            {'type': 'title', 'person': 'Arnold', 'personTitle': ['Ritter', 'Vogt']},
        ]
        kept = [
            {'type': 'title', 'person': 'Arnold', 'personTitle': ['Ritter', 'Edel']},
            {'type': 'title', 'person': 'Anna', 'personTitle': ['Frau'], 'date': '1400'},
        ]
        path = self.write('documents/test.json', {'date': '1395-04-12', 'facts': [titled, *redundant, *kept]})
        path.write_text(json.dumps(json.loads(path.read_text()), ensure_ascii=False, indent=2) + '\n')
        facts.clean_facts(path, validator)
        # Cleanup also sorts the titles of document facts.
        expected = [titled, {**kept[0], 'personTitle': ['Edel', 'Ritter']}, kept[1]]
        self.assertEqual(expected, json.loads(path.read_text())['facts'])

    def test_supported_types_and_flat_names_or_ids(self):
        items = [self.parent(type=kind) for kind in ('parent', 'sibling', 'spouse')]
        items += [self.parent(type='kin', term='Vetter'), {'type': 'title', 'person': 'known_id', 'personTitle': ['Ritter', 'der Ältere']}]
        validator = self.check(self.document(*items))
        self.assertEqual([], validator.diagnostics)
        self.assertEqual(5, validator.counts['typed'])

    def test_required_and_forbidden_fields(self):
        cases = [self.parent(type='father'), self.parent(type=[]),
                 {'type': 'parent', 'person': 'A'}, self.parent(person={'name': 'A'}),
                 self.parent(personId='known_id'), self.parent(type='kin'),
                 self.parent(type='kin', term=' '), {'type': 'title', 'person': 'A'},
                 self.parent(type='title', personTitle=['Ritter']),
                 self.parent(term='Vetter'), self.parent(of=' ')]
        for item in cases:
            with self.subTest(item=item):
                self.assertTrue(self.errors(self.check(self.document(item))))

    def test_title_arrays_not_scalar_null_empty_duplicate_or_nonstring(self):
        for value in ('Ritter', None, [], [''], ['Ritter', 'Ritter'], [17], [['Ritter']]):
            with self.subTest(value=value):
                self.assertTrue(self.errors(self.check(self.document(self.parent(personTitle=value)))))
        self.assertFalse(self.errors(self.check(self.document(self.parent(ofTitle=['Ritter'])))))

    def test_calendar_dates_and_iso_precision(self):
        for value in ('1395', '1395-02', '1396-02-29'):
            self.assertFalse(self.errors(self.check(self.document(self.parent(date=value)))))
        for value in ('0000', '1395-13', '1395-02-29', '1395-2', '1395-04-31', 1395, True, '1395/1396'):
            with self.subTest(value=value):
                self.assertTrue(self.errors(self.check(self.document(self.parent(date=value)))))

    def test_book_note_dates_explicit_even_with_enclosing_date(self):
        for relative in ('books/test.json', 'notes/nested/test.json'):
            self.assertTrue(self.errors(self.check(self.document(self.parent()), relative)))
            self.assertFalse(self.errors(self.check(self.document(self.parent(date='1395')), relative)))
        validator = self.check({'book': 'Example [1872]', 'date': '1872', 'facts': [self.parent()]}, 'elsewhere/book.json')
        self.assertTrue(self.errors(validator))

    def test_inherited_document_date_ranges_and_override(self):
        for value in ('1395/1396', '1395-1396', '1395-04-12--1395-04-15'):
            self.assertFalse(self.errors(self.check(self.document(self.parent(), date=value))))
        self.assertTrue(self.errors(self.check(self.document(self.parent(), date='1396/1395'))))
        self.assertTrue(self.errors(self.check({'facts': [self.parent()]})))
        self.assertFalse(self.errors(self.check(self.document(self.parent(date='1395'), date='bad metadata'))))
        self.assertTrue(self.errors(self.check({'date': '1395-1396', 'entries': [{'facts': ['Untyped']}]})))

    def test_null_dates_rejected_and_optional_dates_omitted(self):
        for relative in ('documents/test.json', 'books/test.json', 'notes/test.json'):
            for item in (self.parent(date=None), {'text': 'Example fact', 'date': None}):
                with self.subTest(relative=relative, item=item):
                    self.assertTrue(self.errors(self.check(self.document(item), relative)))
        self.assertTrue(self.errors(self.check(self.document(self.parent(), date=None))))
        self.assertFalse(self.errors(self.check(self.document(self.parent()))))
        self.assertFalse(self.errors(self.check(self.document({'type': 'generic', 'person': 'Example', 'content': 'Witnessed it.'}))))

    def generic(self, **extra):
        return {'type': 'generic', 'person': 'known_id', 'content': 'Witnessed the agreement at Boxberg.', **extra}

    def test_untyped_facts_and_guesses_rejected_everywhere(self):
        for relative in ('documents/test.json', 'books/test.json', 'notes/test.json'):
            for strict in (False, True):
                for field in ('facts', 'guesses'):
                    value = {'date': '1395', field: ['Old text', {'text': 'Other text', 'date': '1395'}]}
                    with self.subTest(relative=relative, strict=strict, field=field):
                        self.assertEqual(2, len(self.errors(self.check(value, relative, strict))))

    def test_dated_text_only_fact_is_rejected(self):
        item = {
            'date': '1336',
            'text': 'Arnold von Uissigheim led the anti-Jewish violence as König Armleder during the summer.',
        }
        for relative in ('documents/test.json', 'books/test.json', 'notes/test.json'):
            for field in ('facts', 'guesses'):
                with self.subTest(relative=relative, field=field):
                    errors = self.errors(self.check({'date': '1336', field: [item]}, relative))
                    self.assertTrue(any(error.location.endswith('/type') for error in errors))

    def test_generic_schema_and_dates_for_facts_and_guesses(self):
        for field in ('facts', 'guesses'):
            for relative in ('documents/test.json', 'books/test.json', 'notes/test.json'):
                item = self.generic(personTitle=['Ritter'], personDeceased=True)
                if not relative.startswith('documents'):
                    item['date'] = '1395'
                value = {'date': '1395-04-12', field: [item]}
                self.assertEqual([], self.check(value, relative).diagnostics)
                if 'date' in item:
                    del item['date']
                    self.assertTrue(self.errors(self.check(value, relative)))
                else:
                    item['date'] = '1395'
                    self.assertEqual([], self.check(value, relative).diagnostics)
                    for date in ('1395-04-12', None):
                        with self.subTest(field=field, relative=relative, date=date):
                            item['date'] = date
                            self.assertTrue(self.errors(self.check(value, relative)))
        for item in (self.generic(content=' '), self.generic(content=None), self.generic(content=[]),
                     self.generic(person=''), self.generic(personTitle=[]),
                     self.generic(personDeceased='true'), self.generic(of='Other'),
                     self.generic(text='Old field')):
            with self.subTest(item=item):
                self.assertTrue(self.errors(self.check(self.document(item))))
        for field in ('person', 'content'):
            item = self.generic()
            del item[field]
            self.assertTrue(self.errors(self.check(self.document(item))))

    def test_nested_facts_and_bad_arrays(self):
        validator = self.check({'research': [{'facts': [self.parent(date='1395'), None]}]}, 'notes/test.json')
        self.assertEqual(2, validator.counts['facts'])
        self.assertIn('#/research/0/facts/1', self.errors(validator)[0].location)
        self.assertTrue(self.errors(self.check({'facts': 'bad'})))

    def test_non_person_generic_subjects_require_one_subject_and_no_person_metadata(self):
        item = {'type': 'generic', 'subject': 'Boxberg Castle', 'content': 'was attacked.'}
        self.assertEqual([], self.check(self.document(item)).diagnostics)
        for extra in ({'person': 'known_id'}, {'subject': ''}, {'subject': None},
                      {'subject': []}, {'personTitle': ['Ritter']}, {'personDeceased': True}):
            with self.subTest(extra=extra):
                self.assertTrue(self.errors(self.check(self.document({**item, **extra}))))
        self.assertEqual([], self.check(self.document({**item, 'date': '1395'})).diagnostics)
        self.assertTrue(self.errors(self.check(self.document(item), 'books/test.json')))
        self.assertEqual([], self.check(self.document({**item, 'date': '1395'}), 'books/test.json').diagnostics)

    def test_generated_registry_metadata_is_not_source_facts(self):
        validator = self.check([{'name': 'Example', 'relationships': [], 'familyGraph': {
            'coverage': {'facts': {'unresolvedMentions': 0}},
        }}], 'people.json')
        self.assertFalse(validator.diagnostics)
        self.assertEqual(0, validator.counts['facts'])

    def test_guesses_use_fact_shapes_and_require_historical_dates(self):
        entry = {'guesses': [self.parent(date='1395'), self.generic(date='1395')]}
        validator = self.check({'book': 'Example', 'entries': [entry]}, 'books/test.json', strict=True)
        self.assertEqual([], validator.diagnostics)
        self.assertEqual(2, validator.counts['guesses'])
        self.assertEqual(0, validator.counts['facts'])

        entry['guesses'] = [self.parent(), self.generic(date='1395-02-29'), 'Undated interpretation']
        validator = self.check({'book': 'Example', 'entries': [entry]}, 'books/test.json', strict=True)
        self.assertEqual(3, len(self.errors(validator)))
        self.assertEqual(0, len([d for d in validator.diagnostics if d.severity == 'warning']))

    def test_registry_duplicates_collisions_and_unmatched_id_warning(self):
        validator = facts.Validator()
        validator.load_people(self.write('people.json', [
            {'id': 'same', 'name': 'First'}, {'id': 'same', 'name': 'Second'},
            {'id': 'third', 'name': 'same'}]))
        self.assertEqual(2, len(self.errors(validator)))
        self.assertEqual([], self.check(self.document(self.parent(person='Arnold von Rosenberg'))).diagnostics)
        warning = self.check(self.document(self.parent(person='unknown_id'))).diagnostics[0]
        self.assertEqual('warning', warning.severity)

    def test_redundant_name_before_person_reference_in_prose(self):
        validator = facts.Validator()
        validator.load_people(self.write('people.json', [
            {'id': 'wiprecht_von_rosenberg', 'name': 'Wiprecht von Rosenberg'}]))
        validator.given_name_variants.update({'wipert': 'Wiprecht', 'wyprecht': 'Wiprecht'})
        for text in ('Wipert von Rosenberg [wiprecht_von_rosenberg] witnessed it.',
                     'WYPRECHT von Rosenberg [wiprecht_von_rosenberg] witnessed it.',
                     'Wiprecht von Rosenberg [wiprecht_von_rosenberg] witnessed it.'):
            for item in (self.generic(person='wiprecht_von_rosenberg', date='1395', content=text),):
                with self.subTest(item=item):
                    validator.diagnostics.clear()
                    validator.check_fact(item, 'fact', False, False, '1395')
                    self.assertEqual(1, len(self.errors(validator)))
                    self.assertIn('bracketed ID alone', self.errors(validator)[0].message)
        for text in ('[wiprecht_von_rosenberg] witnessed it.',
                     'Other von Rosenberg [wiprecht_von_rosenberg] witnessed it.',
                     'Wipert von Rosenberg [unknown_id] witnessed it.'):
            validator.diagnostics.clear()
            validator.check_fact(self.generic(person='wiprecht_von_rosenberg', date='1395', content=text), 'guess', False, False, '1395', guess=True)
            self.assertEqual([], validator.diagnostics)

    def test_person_ids_in_english_and_fact_or_guess_content_are_bracketed(self):
        for field in ('facts', 'guesses'):
            for text, expected in (('known_id witnessed it.', 2),
                                   ('[known_id] witnessed it.', 0),
                                   ('[known_id witnessed it.', 2),
                                   ('other_known_id witnessed it.', 0)):
                with self.subTest(field=field, text=text):
                    entry = {'english': text, field: [self.generic(content=text)]}
                    validator = self.check({'date': '1395', 'entries': [entry]})
                    errors = self.errors(validator)
                    self.assertEqual(expected, len(errors))
                    for error in errors:
                        self.assertIn('square brackets', error.message)

        validator = self.check(self.document(self.parent()))
        self.assertEqual([], validator.diagnostics)

    def test_cli_exit_status_order_and_malformed_json(self):
        registry = self.write('people.json', [{'id': 'known_id', 'name': 'Known Person'}])
        first = self.write('documents/a.json', self.document(self.parent(type='father')))
        second = self.write('documents/b.json', self.document({'type': 'title', 'person': 'A'}))
        def run(paths):
            return subprocess.run([sys.executable, str(SCRIPT), '--people', str(registry), *map(str, paths)], capture_output=True, text=True)
        a, b = run([first, second]), run([second, first, first])
        self.assertEqual(1, a.returncode)
        self.assertEqual(a.stdout, b.stdout)
        self.assertIn('2 files, 2 facts', a.stdout)
        first.write_text('{broken')
        result = run([first])
        self.assertEqual(1, result.returncode)
        self.assertIn('cannot read JSON', result.stdout)
        self.assertNotIn('Traceback', result.stderr)
        self.assertEqual(1, run([self.root / 'missing.json']).returncode)


if __name__ == '__main__':
    unittest.main()
