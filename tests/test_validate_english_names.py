import contextlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / 'scripts/linters/validate_english_names.py'
spec = importlib.util.spec_from_file_location('validate_english_names', SCRIPT)
validator = importlib.util.module_from_spec(spec)
spec.loader.exec_module(validator)


class EnglishNameContextTests(unittest.TestCase):
    def normalize(self, label, english):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'document.json'
            document = {'label': label, 'entries': [{'english': english, 'original': english}]}
            path.write_text(json.dumps(document), encoding='utf-8')
            with contextlib.redirect_stdout(io.StringIO()):
                validator.main([str(path)])
                first = json.loads(path.read_text(encoding='utf-8'))
                validator.main([str(path)])
                self.assertEqual(first, json.loads(path.read_text(encoding='utf-8')))
            self.assertEqual(first['entries'][0]['original'], english)
            return first['entries'][0]['english']

    def test_single_family_label(self):
        cases = [
            ('Rosenbach', 'Eberhard von Rosenbach'),
            ('Schenk', 'Eberhard von Rossberg'),
            ('Uissigheim', 'Eberhard von Rosenberg'),
            (['Rosenbach', 'ROSENBACH', 'Important'], 'Eberhard von Rosenbach'),
            ([], 'Eberhard von Rosenberg'),
        ]
        for labels, expected in cases:
            with self.subTest(labels=labels):
                self.assertEqual(self.normalize(labels, 'Ebhart von Rosinberg'), expected)

    def test_multiple_family_labels_preserve_rosenberg_spellings(self):
        cases = [
            ['Rosenbach', 'Uissigheim'],
            ['Rosenbach', 'Schenk'],
            ['Uissigheim', 'Schenk'],
            ['UISSIGHEIM', 'Rosenbach', 'Schenk'],
        ]
        for labels in cases:
            with self.subTest(labels=labels):
                self.assertEqual(self.normalize(labels, 'Ebhart von Rosinberg and Hans von Rosenberg.'),
                                 'Eberhard von Rosinberg and Hans von Rosenberg.')

    def test_review_label_preserves_rosenberg_spellings(self):
        for labels in ['to review', ['Rosenbach', 'To Review'], ['Schenk', 'to review']]:
            with self.subTest(labels=labels):
                self.assertEqual(self.normalize(labels, 'Ebhart von Rosinberg and Hans von Rosenberg.'),
                                 'Eberhard von Rosinberg and Hans von Rosenberg.')

    def test_explicit_and_standalone_schenk_use_same_protection(self):
        text = 'Ebhart Schenk von Rosinberg and Schenk von Rosenberg.'
        self.assertEqual(self.normalize('Uissigheim', text),
                         'Eberhard Schenk von Rossberg and Schenk von Rossberg.')
        for labels in ['to review', ['Uissigheim', 'Rosenbach']]:
            with self.subTest(labels=labels):
                self.assertEqual(self.normalize(labels, text),
                                 'Eberhard Schenk von Rosinberg and Schenk von Rosenberg.')

    def test_other_surnames_are_not_changed(self):
        self.assertEqual(self.normalize('Schenk', 'Hans von Lauda and Rosenberg Castle.'),
                         'Hans von Lauda and Rosenberg Castle.')

    def test_equivalent_by_name_spellings_are_normalized(self):
        for source in ['Johannes Münch (Monich) von Rosenberg,', 'Johannes Münch von Rosenberg,']:
            with self.subTest(source=source):
                self.assertEqual(self.normalize('Mönch', source), 'Hans Mönch von Rosenberg,')

    def test_different_or_unknown_parenthetical_by_name_is_preserved(self):
        for variant in ['Schenk', 'Unlisted']:
            source = f'Johannes Münch ({variant}) von Rosenberg,'
            with self.subTest(variant=variant):
                self.assertEqual(self.normalize([], source), source)


if __name__ == '__main__':
    unittest.main()
