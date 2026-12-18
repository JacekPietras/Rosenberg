import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("seal_source_test_server", ROOT / "docs/serve.py")
viewer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(viewer)


class SealSourceTests(unittest.TestCase):
    def test_selects_seals_and_linked_citations_and_reindexes_changed_files(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "data/documents").mkdir(parents=True)
            paths = [f"data/documents/{name}.json" for name in ("citation", "legacy", "modern", "removed", "unrelated")]
            documents = [
                {"entries": [{"source": "Archive A", "url": "https://example.org/a"}]},
                {"entries": [{"source": "Archive B", "img": "image.jpg", "seals": [{}]}]},
                {"entries": [{"source": "Archive A; Archive C", "img": [{"src": "scan.jpg", "seals": [{}]}]}]},
                {"entries": [{"img": [{"src": "scan.jpg", "deleted": True, "seals": [{}]}]}]},
                {"entries": [{"source": "Archive D"}]},
            ]
            for path, document in zip(paths, documents, strict=True):
                (root / path).write_text(json.dumps(document), encoding="utf-8")
            files = [{"path": path, "version": 1} for path in paths]
            with patch.object(viewer, "ROOT", root), patch.object(viewer, "seal_source_index", {}):
                self.assertEqual(viewer.indexed_seal_paths(files), paths[:3])
                with patch.object(viewer, "seal_source_metadata", side_effect=AssertionError("unchanged records should use the index")):
                    self.assertEqual(viewer.indexed_seal_paths(files), paths[:3])
                (root / paths[2]).write_text('{"entries": []}', encoding="utf-8")
                files[2]["version"] += 1
                self.assertEqual(viewer.indexed_seal_paths(files), [paths[1]])
                self.assertEqual(viewer.indexed_seal_paths([files[0], *files[2:]]), [])
