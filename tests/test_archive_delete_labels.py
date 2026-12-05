import contextlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts/linters/archive_delete_labels.py"
spec = importlib.util.spec_from_file_location("archive_delete_labels", SCRIPT)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ArchiveDeleteLabelsTests(unittest.TestCase):
    def test_moves_string_and_array_labels_preserving_other_fields(self):
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            (directory / "nested").mkdir()
            for path, label in [(directory / "1500.json", "delete"),
                                (directory / "nested/1501.json", ["Franken", "delete"])]:
                path.write_text(json.dumps({"date": "1500", "label": label, "entries": [{"german": "ö"}]}))
            (directory / "1502.json").write_text('{"label": "keep"}')
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertTrue(module.archive_documents(directory))
                self.assertTrue(module.archive_documents(directory))
            for name in ("1500.json", "nested/1501.json"):
                self.assertFalse((directory / name).exists())
                self.assertEqual({"date": "1500", "entries": [{"german": "ö"}]},
                                 json.loads((directory / "deleted" / name).read_text()))
            self.assertTrue((directory / "1502.json").exists())

    def test_collision_preserves_both_files(self):
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            (directory / "deleted").mkdir()
            source = directory / "1500.json"
            target = directory / "deleted/1500.json"
            source.write_text('{"label": "delete"}')
            target.write_text('existing')
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertFalse(module.archive_documents(directory))
            self.assertEqual('{"label": "delete"}', source.read_text())
            self.assertEqual('existing', target.read_text())

    def test_duplicate_fields_are_not_rewritten(self):
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp)
            source = directory / "1500.json"
            source.write_text('{"label": "delete", "date": "1", "date": "2"}')
            self.assertTrue(module.archive_documents(directory))
            self.assertTrue(source.exists())


if __name__ == "__main__":
    unittest.main()
