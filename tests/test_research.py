from contextlib import redirect_stdout
from io import StringIO
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch


SCRIPT = Path(__file__).resolve().parents[1] / "scripts/research.py"
sys.path.insert(0, str(SCRIPT.parent))
import research


class ResearchTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)

    def write(self, name, record):
        path = self.root / "data" / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(record), encoding="utf-8")
        return path

    def query(self, *args):
        process = subprocess.run(
            [sys.executable, str(SCRIPT), "--root", str(self.root), *args],
            capture_output=True, text=True, check=True,
        )
        return json.loads(process.stdout)

    def test_long_entry_matches_terms_in_distant_passages_and_keeps_citation(self):
        body = "Boxberg. " + "Other material. " * 120 + "Four sureties."
        self.write("documents/1415.json", {
            "date": "1415", "entries": [{"english": body, "source": "Charter A"}],
        })
        result, = self.query("search", "Boxberg sureties")["results"]
        self.assertEqual(result["ref"], "data/documents/1415.json#/entries/0")
        self.assertEqual(result["source"], "Charter A")
        methods = [method for match in result["matches"] for method in match["methods"]]
        self.assertIn("all terms in entry", methods)
        self.assertNotIn("all terms", methods)
        for match in result["matches"]:
            self.assertTrue(body[match["offset"]:].startswith(match["text"]))

    def test_scope_and_index_refresh_follow_renames_deletions_and_date_precision(self):
        source = self.write("documents/141X.json", {
            "date": "141X", "transcribed": True, "entries": [{"german": "Ebirhard von Bocksberg"}],
        })
        self.write("documents/deleted/1411.json", {
            "date": "1411", "entries": [{"german": "Ebirhard von Bocksberg"}],
        })
        self.write("notes/example.json", {"entries": [{"english": "Undated research"}]})
        note_scope = self.query("scope", "--from", "1415", "--to", "1415", "--include-undated")
        self.assertEqual(note_scope["entry_count"], 2)
        result, = self.query("search", "--name", "Boxberg")["results"]
        self.assertEqual(result["date"], "141X")
        self.assertIn("Bocksberg", result["matches"][0]["text"])
        self.assertEqual(result["matches"][0]["methods"], ["similar spelling"])
        self.write("documents/141X.json", {
            "date": "141X", "transcribed": True,
            "entries": [{"german": "Ebirhard von Bocksberg und ein Zeuge"}],
        })
        result, = self.query("search", "Zeuge")["results"]
        self.assertIn("Zeuge", result["matches"][0]["text"])
        renamed = source.rename(source.with_name("141X_1.json"))
        entry, = self.query("scope", "--from", "1415", "--to", "1415")["entries"]
        self.assertIn("141X_1.json", entry["ref"])
        renamed.rename(source.parent / "deleted" / renamed.name)
        self.assertEqual(self.query("search", "--name", "Boxberg")["results"], [])

    def test_known_place_and_given_name_variants(self):
        self.write("places.json", [{"id": "boxberg", "variations": ["Boxberg", "Bocksberg"]}])
        (self.root / "data/names.md").write_text("# Men\nEberhard, Ebirhard\n", encoding="utf-8")
        self.write("documents/1420.json", {"date": "1420", "entries": [{"german": "Ebirhard zu Bocksberg"}]})
        for name in ("Boxberg", "Eberhard"):
            result, = self.query("search", "--name", name)["results"]
            self.assertIn("name", result["matches"][0]["methods"])

    def test_follow_finds_alternate_phrases_across_years_and_links_active_scans(self):
        image = "https://archive.example/original.jpg"
        self.write("documents/1443.json", {
            "date": "1443", "entries": [{"german": "Conrad zu Clingenberg"}],
        })
        self.write("documents/1442.json", {
            "date": "1442", "entries": [
                {"german": "Conrad zu Klingenberg", "url": "https://archive.example/record",
                 "img": [{"src": image}, {"src": image}, {"src": "old.jpg", "deleted": True}]},
                {"german": "Conrad war zu Wertheim. Klingenberg wurde später verkauft."},
            ],
        })
        args = ("follow", "zu Klingenberg", "zu Clingenberg")
        output = self.query(*args)
        self.assertEqual(output["entry_count"], 2)
        self.assertEqual([r["date"] for r in output["results"]], ["1442", "1443"])
        first = output["results"][0]
        self.assertEqual(first["ref"], "data/documents/1442.json#/entries/0")
        self.assertEqual(first["images"], [image])
        self.assertEqual(first["url"], "https://archive.example/record")
        self.assertEqual(self.query(*args, "--from", "1443")["entry_count"], 1)

    def test_semantic_results_do_not_displace_keyword_results(self):
        self.write("documents/1408.json", {"entries": [{"english": "Sureties for Boxberg"}]})
        self.write("documents/1409.json", {"entries": [{"english": "Guarantors for another deed"}]})
        args = ("search", "Boxberg sureties", "--limit", "1")
        baseline = self.query(*args)
        report = StringIO()
        with patch.object(research, "vector_matches", return_value=[(2, 2)]), redirect_stdout(report):
            self.assertEqual(research.main(["--root", str(self.root), *args, "--semantic"]), 0)
        result = json.loads(report.getvalue())
        self.assertEqual(result["results"], baseline["results"])
        semantic, = result["semantic_results"]
        self.assertEqual(semantic["ref"], "data/documents/1409.json#/entries/0")
        self.assertEqual(semantic["matches"][0]["methods"], ["semantic"])


if __name__ == "__main__":
    unittest.main()
