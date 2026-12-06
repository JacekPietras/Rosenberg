#!/usr/bin/env python3
"""Run the repository's data linters."""

from pathlib import Path
import re
import subprocess
import sys
import json
import argparse
from document_paths import json_paths


ROOT = Path(__file__).resolve().parent.parent
LINTERS = Path(__file__).resolve().parent / "linters"
TRUNCATION_MARKER = "(line truncated to 2000 chars)"
CHECKS = (
    "archive_delete_labels.py",
    "normalize_document_filenames.py",
    "normalize_sources.py",
    "normalize_names.py",
    "validate_name_variants.py",
    "normalize_hidden_places.py",
    "validate_documents.py",
    "normalize_fact_names.mjs",
    "validate_english_names.py",
    "validate_facts.py",
)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--all",
        action="store_true",
        help="include records in the active collection normally skipped by document validation",
    )
    args = parser.parse_args(argv)
    failed = False
    issues = 0
    normalized_names = 0
    data_root = ROOT / "data"
    for path in sorted(json_paths(data_root, data_root / "documents/deleted")):
        duplicates = []
        truncated_fields = []

        def reject_duplicate_fields(pairs):
            fields = set()
            for field, value in pairs:
                if field in fields:
                    duplicates.append(field)
                fields.add(field)
            return dict(pairs)

        def find_truncated_fields(value, field_path="$"):
            if isinstance(value, dict):
                for field, child in value.items():
                    find_truncated_fields(child, f"{field_path}.{field}")
            elif isinstance(value, list):
                for index, child in enumerate(value):
                    find_truncated_fields(child, f"{field_path}[{index}]")
            elif isinstance(value, str) and TRUNCATION_MARKER in value:
                truncated_fields.append(field_path)

        try:
            with path.open(encoding="utf-8") as source:
                data = json.load(source, object_pairs_hook=reject_duplicate_fields)
        except (OSError, json.JSONDecodeError):
            # The schema validators report unreadable or malformed JSON.
            continue
        find_truncated_fields(data)
        for field in duplicates:
            print(f"Duplicate JSON field: {path.relative_to(ROOT)}: {field}")
            issues += 1
            failed = True
        for field_path in truncated_fields:
            print(
                f"Truncated JSON field: {path.relative_to(ROOT)}: {field_path} "
                f"contains {TRUNCATION_MARKER}"
            )
            issues += 1
            failed = True
    for check in CHECKS:
        command = (["node", str(LINTERS / check)] if check.endswith(".mjs")
                   else [sys.executable, str(LINTERS / check)])
        if args.all and check == "validate_documents.py":
            command.append("--all")
        result = subprocess.run(
            command,
            cwd=ROOT,
            capture_output=True,
            text=True,
        )
        for line in result.stdout.splitlines(keepends=True):
            if line.startswith("Checked documents:"):
                match = re.search(r", (\d+) warning\(s\), (\d+) error\(s\)\.", line)
                if match:
                    issues += int(match[1]) + int(match[2])
            elif line.startswith("Checked visible places:"):
                match = re.search(r": (\d+) error\(s\)\.", line)
                if match:
                    issues += int(match[1])
            elif line.startswith("Checked English name forms:"):
                match = re.search(r": (\d+) finding\(s\)\.", line)
                if match:
                    issues += int(match[1])
            elif line.startswith("Checked name variants:"):
                match = re.search(r": (\d+) warning\(s\)\.", line)
                if match:
                    issues += int(match[1])
            elif line.startswith("Checked document filenames:"):
                match = re.search(r": (\d+) warning\(s\)\.", line)
                if match:
                    issues += int(match[1])
            elif line.startswith("Checked ") and " facts (" in line:
                match = re.search(r": (\d+) errors?, (\d+) warnings?\.", line)
                if match:
                    issues += int(match[1]) + int(match[2])
            elif line.startswith("Normalized "):
                match = re.search(r"Normalized (\d+)", line)
                if match:
                    normalized_names += int(match[1])
            else:
                sys.stdout.write(line)
        sys.stdout.write(result.stderr)
        failed = failed or result.returncode != 0
        if check == "archive_delete_labels.py" and result.returncode != 0:
            return 1  # Do not rename or normalize documents that could not be archived.
    def generate_mentions():
        result = subprocess.run(
            # Native compilation of the large recognition patterns can exhaust
            # V8's heap. Interpret them in this process instead.
            ["node", "--regexp-interpret-all", str(LINTERS / "generate_mentions.mjs")],
            cwd=ROOT,
            capture_output=True,
            text=True,
        )
        sys.stdout.write("".join(
            line for line in result.stdout.splitlines(keepends=True) if not line.startswith("Updated mentions:")))
        sys.stdout.write(result.stderr)
        return result.returncode != 0

    failed = generate_mentions() or failed
    enrichment = subprocess.run(
        ["node", str(LINTERS / "enrich_fact_titles.mjs"), "--apply"],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    enriched_titles = False
    for line in enrichment.stdout.splitlines(keepends=True):
        if line.startswith("Checked fact titles"):
            match = re.search(r": (\d+) finding\(s\)", line)
            enriched_titles = not match or int(match[1]) > 0
        else:
            sys.stdout.write(line)
    sys.stdout.write(enrichment.stderr)
    failed = failed or enrichment.returncode != 0
    # Generated mentions only depend on the data, so they are stale again only
    # when enrichment rewrote something (or its outcome is unknown).
    if enriched_titles or enrichment.returncode != 0:
        failed = generate_mentions() or failed
    review_list = subprocess.run(
        ["node", "--regexp-interpret-all", str(LINTERS / "generate_review_list.mjs")],
        cwd=ROOT, capture_output=True, text=True,
    )
    sys.stdout.write(review_list.stdout)
    sys.stdout.write(review_list.stderr)
    failed = failed or review_list.returncode != 0
    title_check = subprocess.run(
        ["node", str(LINTERS / "split_person_titles.mjs")],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    for line in title_check.stdout.splitlines(keepends=True):
        if line.startswith("Checked fact participant names:"):
            match = re.search(r": (\d+) finding\(s\)", line)
            if match:
                issues += int(match[1])
        else:
            sys.stdout.write(line)
    sys.stdout.write(title_check.stderr)
    failed = failed or title_check.returncode != 0
    if issues or normalized_names:
        print(f"Lint found {issues} issue(s); normalized {normalized_names} English name form(s).")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
