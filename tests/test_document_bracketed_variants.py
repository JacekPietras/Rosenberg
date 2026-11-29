import importlib.util
from pathlib import Path
import unittest


path = Path(__file__).resolve().parents[1] / 'scripts/linters/validate_documents.py'
spec = importlib.util.spec_from_file_location('validate_documents', path)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class BracketedVariantsTest(unittest.TestCase):
    def test_place_wildcards(self):
        variants = {
            'urhausen': {('place', 0)}, 'urhusen': {('place', 0)},
            'otherhausen': {('place', 1)}, 'otherhusen': {('place', 1)},
            'johann': {('name', 0)}, 'johannes': {('name', 0)},
        }
        canonicals = {('place', 0): 'Urhausen', ('place', 1): 'Otherhausen', ('name', 0): 'Johann'}
        clean = lambda text: module.remove_bracketed_variants(text, (variants, canonicals))
        for original, expected in [
            ('von Urhausen (-husen)', 'von Urhausen'),
            ('von Urhausen (Urh-sen)', 'von Urhausen'),
            ('von Urhausen (-HUSEN)', 'von Urhausen'),
            ('von Urhausen (-n)', 'von Urhausen (-n)'),
            ('von Urhausen (-xyz)', 'von Urhausen (-xyz)'),
            ('von Urhausen (other-)', 'von Urhausen (other-)'),
            ('Johann (Johan-)', 'Johann (Johan-)'),
            ('Johann (Johannes)', 'Johann'),
        ]:
            with self.subTest(original=original):
                self.assertEqual(clean(original), expected)


if __name__ == '__main__':
    unittest.main()
