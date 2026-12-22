import contextlib
import importlib.util
import io
import json
import subprocess
import unittest
from pathlib import Path
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts/archive_search/check_variations.py'
spec = importlib.util.spec_from_file_location('check_variations', SCRIPT)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class VariationChecks(unittest.TestCase):
    def test_landesarchiv_bw_dotted_checks_reuse_saved_positive_and_negative(self):
        checker = module.Checker('landesarchiv_bw')
        checker.answers = {'von Example': True, 'v Example': False}
        checker.last_finished = 0
        with patch.object(module.time, 'sleep') as sleep, patch.object(module.subprocess, 'run') as run:
            self.assertTrue(checker.exists('von. Example'))
            self.assertFalse(checker.exists('v. Example'))
            checker.run('von. Example')
        sleep.assert_not_called()
        run.assert_not_called()

    def test_landesarchiv_bw_uncached_dotted_query_checks_undotted_query_once(self):
        checker = module.Checker('landesarchiv_bw')
        with patch.object(module.subprocess, 'run', return_value=subprocess.CompletedProcess([], 0, 'true')) as run:
            self.assertTrue(checker.exists('v. Example'))
            self.assertTrue(checker.exists('v Example'))
        run.assert_called_once()
        self.assertEqual(run.call_args.args[0][2:], ['v Example', '--exists'])

    def test_regesta_search_quotes_particle_and_place(self):
        checked = []
        def exists(_self, query):
            checked.append(query)
            return query in ('von Rosenberg', 'Eberhard')
        with patch.object(module, 'surname_variants', return_value=['Rosenberg']), \
             patch.object(module, 'name_variants', return_value=['Eberhard']), \
             patch.object(module.Checker, 'exists', exists), \
             patch.object(module.Checker, 'run') as search, \
             patch('sys.argv', ['check_variations.py', 'regesta_imperii', 'Eberhard von Rosenberg']):
            self.assertEqual(module.main(), 0)
        self.assertIn('von Rosenberg', checked)
        search.assert_called_once_with('Eberhard von Rosenberg')
        checker = module.Checker('regesta_imperii')
        with patch.object(module.subprocess, 'run', return_value=subprocess.CompletedProcess([], 0)) as run:
            checker.run('Eberhard von Rosenberg')
        self.assertIn('--phrase', run.call_args.args[0])
        self.assertIn('von Rosenberg', run.call_args.args[0])

    def test_regesta_quotes_a_longer_query_without_particle(self):
        self.assertEqual(module.regesta_phrase('Eberhard Rosenberg'), 'Eberhard Rosenberg')
        self.assertIsNone(module.regesta_phrase('Rosenberg'))
        saved = {'archive': 'regesta_imperii',
                 'queries': {'Eberhard Rosenberg': True, 'Herman Rosenberg': True, 'Rosenberg': True},
                 'phraseQueries': {'Herman Rosenberg': False}}
        with patch.object(module.Path, 'read_text', return_value=json.dumps(saved)), \
             patch.object(module, 'search_delay', return_value=15):
            checker = module.Checker('regesta_imperii')
        self.assertEqual(checker.answers, {'Rosenberg': True, 'Herman Rosenberg': False})

    def test_actual_variant_sources_preserve_distinct_spellings(self):
        self.assertIn('Eberhardi', module.name_variants('Eberhard', module.ROOT / 'data/names.md'))
        surnames = module.surname_variants('Rosenberg', module.ROOT / 'data/places.json')
        self.assertIn('Rosinberg', surnames)
        self.assertIn('Rosenburgk', surnames)
        self.assertIn('Rossenberg', surnames)

    def test_title_and_zu_are_screened_and_combined(self):
        checked = []
        def exists(_self, query):
            checked.append(query)
            return query in ('Lauda', 'von Lauda', 'zu Lauda', 'des Lauda', 'vogt', 'advocatus', 'vogt zu Lauda')
        output = io.StringIO()
        with patch.object(module, 'surname_variants', return_value=['Lauda']), \
             patch.object(module, 'title_variants', return_value=['vogt', 'Voigt', 'advocatus']), \
             patch.object(module.Checker, 'exists', exists), \
             patch.object(module.Checker, 'run') as search, \
             patch('sys.argv', ['check_variations.py', 'monasterium', 'vogt zu Lauda']), \
             contextlib.redirect_stdout(output):
            self.assertEqual(module.main(), 0)
        self.assertEqual(checked, ['von Lauda', 'v Lauda', 'v. Lauda', 'von. Lauda', 'de Lauda',
                                   'zu Lauda', 'des Lauda', 'Lauda', 'vogt', 'Voigt', 'advocatus'])
        self.assertEqual([c.args[0] for c in search.call_args_list],
                         ['vogt von Lauda', 'vogt zu Lauda', 'vogt des Lauda', 'vogt Lauda',
                          'advocatus von Lauda', 'advocatus zu Lauda', 'advocatus des Lauda', 'advocatus Lauda'])

    def test_given_name_with_zu_never_checks_zu_or_des(self):
        checked = []
        def exists(_self, query):
            checked.append(query)
            return query in ('Lauda', 'Eberhard')
        with patch.object(module, 'surname_variants', return_value=['Lauda']), \
             patch.object(module, 'name_variants', return_value=['Eberhard']), \
             patch.object(module.Checker, 'exists', exists), \
             patch.object(module.Checker, 'run') as search, \
             patch('sys.argv', ['check_variations.py', 'monasterium', 'Eberhard zu Lauda']), \
             contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(module.main(), 0)
        self.assertNotIn('zu Lauda', checked)
        self.assertNotIn('des Lauda', checked)
        self.assertIn('von Lauda', checked)
        search.assert_called_once_with('Eberhard Lauda')

    def test_place_without_given_name_never_searches_the_lone_surname(self):
        checked = []
        def exists(_self, query):
            checked.append(query)
            return query in ('Rosenberg', 'Rosinberg', 'von Rosenberg', 'de Rosinberg')
        with patch.object(module, 'surname_variants', return_value=['Rosenberg', 'Rosinberg']), \
             patch.object(module.Checker, 'exists', exists), \
             patch.object(module.Checker, 'run') as search, \
             patch('sys.argv', ['check_variations.py', 'monasterium', 'von Rosenberg']):
            self.assertEqual(module.main(), 0)
        self.assertIn('v. Rosenberg', checked)
        self.assertIn('von. Rosinberg', checked)
        self.assertNotIn('Rosenberg', checked)
        self.assertNotIn('Rosinberg', checked)
        self.assertEqual([call.args[0] for call in search.call_args_list],
                         ['von Rosenberg', 'de Rosinberg'])

    def test_name_with_or_without_particle_searches_both_forms(self):
        def exists(_self, query):
            return query in ('Rosenberg', 'von Rosenberg', 'Eberhard')
        for name in ('Eberhard Rosenberg', 'Eberhard von Rosenberg', 'Eberhard v. Rosenberg'):
            with self.subTest(name=name), \
                 patch.object(module, 'surname_variants', return_value=['Rosenberg']), \
                 patch.object(module, 'name_variants', return_value=['Eberhard']), \
                 patch.object(module.Checker, 'exists', exists), \
                 patch.object(module.Checker, 'run') as search, \
                 patch('sys.argv', ['check_variations.py', 'monasterium', name]):
                self.assertEqual(module.main(), 0)
                self.assertEqual([call.args[0] for call in search.call_args_list],
                                 ['Eberhard von Rosenberg', 'Eberhard Rosenberg'])

    def test_lone_word_is_rejected(self):
        with patch('sys.argv', ['check_variations.py', 'monasterium', 'Rosenberg']), \
             contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            module.main()

    def test_multiword_title_variants(self):
        self.assertEqual(module.title_variants('der Rote', module.ROOT / 'data/titles-office.md'),
                         ['der Rote', 'Rufus'])

    def test_screening_and_full_queries(self):
        checked = []
        def exists(_self, query):
            checked.append(query)
            return query in ('Rosinberg', 'von Rosinberg', 'de Rosinberg', 'Eberhard', 'Eberhard von Rosinberg')
        output = io.StringIO()
        with patch.object(module, 'surname_variants', return_value=['Rosenburgk', 'Rosinberg']), \
             patch.object(module, 'name_variants', return_value=['Eberhard', 'Everhard']), \
             patch.object(module.Checker, 'exists', exists), \
             patch.object(module.Checker, 'run') as search, \
             patch('sys.argv', ['check_variations.py', 'monasterium', 'Eberhard von Rosenberg']), \
             contextlib.redirect_stdout(output):
            self.assertEqual(module.main(), 0)
        self.assertEqual(checked, ['von Rosenburgk', 'v Rosenburgk', 'v. Rosenburgk', 'von. Rosenburgk',
                                   'de Rosenburgk', 'Rosenburgk', 'von Rosinberg', 'v Rosinberg',
                                   'v. Rosinberg', 'von. Rosinberg', 'de Rosinberg', 'Rosinberg',
                                   'Eberhard', 'Everhard'])
        self.assertEqual([c.args[0] for c in search.call_args_list],
                         ['Eberhard von Rosinberg', 'Eberhard de Rosinberg', 'Eberhard Rosinberg'])

    def test_bare_surname_still_used_when_all_prefixes_absent(self):
        checked = []
        def exists(_self, query):
            checked.append(query)
            return query in ('Rosinberg', 'Eberhard')
        output = io.StringIO()
        with patch.object(module, 'surname_variants', return_value=['Rosinberg']), \
             patch.object(module, 'name_variants', return_value=['Eberhard']), \
             patch.object(module.Checker, 'exists', exists), \
             patch.object(module.Checker, 'run') as search, \
             patch('sys.argv', ['check_variations.py', 'monasterium', 'Eberhard von Rosenberg']), \
             contextlib.redirect_stdout(output):
            self.assertEqual(module.main(), 0)
        self.assertEqual(checked, ['von Rosinberg', 'v Rosinberg', 'v. Rosinberg',
                                   'von. Rosinberg', 'de Rosinberg', 'Rosinberg', 'Eberhard'])
        search.assert_called_once_with('Eberhard Rosinberg')

    def test_normal_search_calls_script_without_exists_and_stops_on_failure(self):
        checker = module.Checker('monasterium')
        with patch.object(module.subprocess, 'run', return_value=subprocess.CompletedProcess([], 0)) as run:
            checker.run('Eberhard von Rosinberg')
        command = run.call_args.args[0]
        self.assertNotIn('--exists', command)
        self.assertIn('--skip-existing', command)
        self.assertIn('Eberhard von Rosinberg', command)
        with patch.object(module.subprocess, 'run', return_value=subprocess.CompletedProcess([], 1)):
            with self.assertRaises(RuntimeError):
                checker.run('Eberhard Rosinberg')

    def test_http_500_continues_following_final_queries(self):
        def exists(_self, query):
            return query in ('Rosinberg', 'von Rosinberg', 'Eberhard')
        def run(checker, query):
            if query == 'Eberhard von Rosinberg':
                checker.failed.append(query)
        with patch.object(module, 'surname_variants', return_value=['Rosinberg']), \
             patch.object(module, 'name_variants', return_value=['Eberhard']), \
             patch.object(module.Checker, 'exists', exists), \
             patch.object(module.Checker, 'run', autospec=True, side_effect=run) as search, \
             patch('sys.argv', ['check_variations.py', 'monasterium', 'Eberhard von Rosenberg']), \
             contextlib.redirect_stderr(io.StringIO()) as errors:
            self.assertEqual(module.main(), 1)
        self.assertEqual([call.args[1] for call in search.call_args_list],
                         ['Eberhard von Rosinberg', 'Eberhard Rosinberg'])
        self.assertIn('Eberhard von Rosinberg', errors.getvalue())

    def test_http_500_screening_remains_possible(self):
        checker = module.Checker('monasterium')
        checker.answers = {}  # ignore the answers saved in data/archive_search
        with patch.object(module.subprocess, 'run', return_value=subprocess.CompletedProcess([], 75, '')), \
             contextlib.redirect_stderr(io.StringIO()):
            self.assertTrue(checker.exists('Rosinberg'))
        self.assertEqual(checker.failed, ['Rosinberg'])

    def test_absent_surnames_skip_all_names(self):
        with patch.object(module, 'surname_variants', return_value=['Absent']), \
             patch.object(module.Checker, 'exists', return_value=False) as check, \
             patch('sys.argv', ['check_variations.py', 'monasterium', 'Eberhard von Rosenberg']):
            self.assertEqual(module.main(), 0)
        self.assertEqual([call.args[0] for call in check.call_args_list],
                         ['von Absent', 'v Absent', 'v. Absent', 'von. Absent', 'de Absent', 'Absent'])


if __name__ == '__main__':
    unittest.main()
