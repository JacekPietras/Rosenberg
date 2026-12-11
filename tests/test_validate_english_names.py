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

    def test_context_and_precedence(self):
        cases = [
            ('Rosenbach', 'Eberhard von Rosenbach'),
            ('Schenk', 'Eberhard von Rossberg'),
            (['Uissigheim', 'Rosenbach', 'Schenk'], 'Eberhard von Rosenberg'),
            (['Rosenbach', 'Schenk'], 'Eberhard von Rosenbach'),
            ([], 'Eberhard von Rosenberg'),
        ]
        for labels, expected in cases:
            with self.subTest(labels=labels):
                self.assertEqual(self.normalize(labels, 'Ebhart von Rosinberg'), expected)

    def test_explicit_schenk_overrides_labels_and_standalone(self):
        text = 'Ebhart Schenk von Rosinberg and Schenk von Rosenberg.'
        self.assertEqual(self.normalize(['Uissigheim', 'Rosenbach'], text),
                         'Eberhard Schenk von Rossberg and Schenk von Rossberg.')

    def test_other_surnames_are_not_changed(self):
        self.assertEqual(self.normalize('Schenk', 'Hans von Lauda and Rosenberg Castle.'),
                         'Hans von Lauda and Rosenberg Castle.')


if __name__ == '__main__':
    unittest.main()
