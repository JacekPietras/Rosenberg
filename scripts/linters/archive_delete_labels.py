#!/usr/bin/env python3
"""Move documents labeled delete into the soft-deleted collection."""

import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))
from document_paths import json_paths


def archive_documents(directory):
    deleted = directory / "deleted"
    success = True
    for path in sorted(json_paths(directory, deleted)):
        duplicate = False

        def object_pairs(pairs):
            nonlocal duplicate
            result = {}
            for key, value in pairs:
                if key in result:
                    duplicate = True
                result[key] = value
            return result

        try:
            original = path.read_text(encoding="utf-8")
            document = json.loads(original, object_pairs_hook=object_pairs)
        except (OSError, UnicodeError, ValueError):
            continue  # Other checks report unreadable or malformed documents.
        if duplicate or not isinstance(document, dict):
            continue
        labels = document.get("label")
        if labels != "delete" and not (isinstance(labels, list) and "delete" in labels):
            continue
        target = deleted / path.relative_to(directory)
        try:
            target.parent.mkdir(parents=True, exist_ok=True)
            document.pop("label")
            updated = json.dumps(document, ensure_ascii=False, indent=2)
            if original.endswith("\n"):
                updated += "\n"
            # Exclusive creation prevents a collision from overwriting an archive.
            with target.open("x", encoding="utf-8") as destination:
                try:
                    destination.write(updated)
                except BaseException:
                    target.unlink(missing_ok=True)
                    raise
            try:
                path.unlink()
            except OSError:
                target.unlink(missing_ok=True)
                raise
            print(f"Archived {path} -> {target}")
        except (OSError, UnicodeError) as exc:
            print(f"{path}: error: cannot archive document: {exc}")
            success = False
    return success


if __name__ == "__main__":
    sys.exit(0 if archive_documents(ROOT / "data/documents") else 1)
