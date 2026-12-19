import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


LINTER = Path(__file__).resolve().parents[1] / 'scripts/linters/validate_documents.py'


class ResearchCountTest(unittest.TestCase):
    def lint(self, document, *options):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / '1399-01-01.json'
            path.write_text(json.dumps(document), encoding='utf-8')
            result = subprocess.run(
                [sys.executable, str(LINTER), *options, str(path)],
                capture_output=True, text=True, check=False,
            )
            return json.loads(path.read_text(encoding='utf-8')), result

    def test_counter_follows_review_label(self):
        for label, retained in [('to review', True), (['to review', 'Proposed: Uissigheim'], True),
                                ('Uissigheim', False), (['Schenk', 'Uissigheim'], False), (None, True)]:
            with self.subTest(label=label):
                document = {'date': '1399-01-01', 'label': label, 'researchCount': 2, 'entries': []}
                updated, result = self.lint(document)
                self.assertEqual(result.returncode, 0, result.stdout)
                self.assertEqual(updated.get('researchCount'), 2 if retained else None)

    def test_legacy_deleted_counter_removed_with_and_without_all(self):
        for options in [(), ('--all',)]:
            with self.subTest(options=options):
                updated, result = self.lint({'date': '1399-01-01', 'deleted': True,
                                             'label': 'to review', 'researchCount': 2, 'entries': []}, *options)
                self.assertEqual(result.returncode, 0, result.stdout)
                self.assertNotIn('researchCount', updated)

    def test_invalid_counter_is_reported(self):
        for value in [-1, True, 1.5, '2', None]:
            with self.subTest(value=value):
                _, result = self.lint({'date': '1399-01-01', 'label': 'to review',
                                       'researchCount': value, 'entries': []})
                self.assertNotEqual(result.returncode, 0)
                self.assertIn('#/researchCount: error: expected a nonnegative integer', result.stdout)


if __name__ == '__main__':
    unittest.main()
