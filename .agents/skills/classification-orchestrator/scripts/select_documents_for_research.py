#!/usr/bin/env python3
"""Select documents for research and increment their counters before returning them."""

import argparse
import fcntl
import json
import os
import re
import sys
import tempfile
from pathlib import Path
from stat import S_IMODE


ROOT = Path(__file__).resolve().parents[4]
DOCUMENTS = ROOT / "data" / "documents"


def update_count(source, count):
    """Change the root counter while leaving the rest of the file verbatim."""
    decoder = json.JSONDecoder()
    opening = source.index("{") + 1
    space = re.match(r"\s*", source[opening:]).group()
    position = opening + len(space)
    while source[position] != "}":
        key, end = decoder.raw_decode(source, position)
        start = re.compile(r"\s*:\s*").match(source, end).end()
        _, end = decoder.raw_decode(source, start)
        if key == "researchCount":
            return source[:start] + str(count) + source[end:]
        delimiter = re.compile(r"\s*").match(source, end).end()
        if source[delimiter] == "}":
            break
        position = re.compile(r"\s*").match(source, delimiter + 1).end()
    return source[:opening] + f'{space}"researchCount": {count},' + source[opening:]


def write_document(path, original, updated):
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, suffix=".tmp", delete=False) as file:
            temporary = Path(file.name)
            file.write(updated.encode("utf-8"))
        temporary.chmod(S_IMODE(path.stat().st_mode))
        if path.read_bytes() != original:
            raise ValueError(f"{path}: document changed during selection")
        temporary.replace(path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def select(limit, max_count, scope):
    if scope is None:
        paths = sorted(DOCUMENTS.glob("*.json"))
    else:
        paths = sorted({(ROOT / name).resolve() for name in scope})
        for path in paths:
            if (not path.is_relative_to(DOCUMENTS) or path.suffix != ".json"
                    or path.is_relative_to(DOCUMENTS / "deleted")):
                raise ValueError(f"{path}: expected an active document JSON path")

    # Lock the directory so selectors serialize without a persistent lock file.
    lock = os.open(DOCUMENTS, os.O_RDONLY)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX)
        selected = []
        next_count = None
        for path in paths:
            if len(selected) == limit:
                break
            if path.is_symlink() or not path.is_file():
                continue
            original = path.read_bytes()
            source = original.decode("utf-8")
            document = json.loads(source)
            labels = document.get("label")
            if isinstance(labels, str):
                labels = [labels]
            if (not isinstance(labels, list) or "to review" not in labels
                    or "delete" in labels or document.get("deleted") in (True, "true")
                    or any(isinstance(label, str) and label.casefold().startswith("proposed:")
                           for label in labels)
                    or (scope is None and labels != ["to review"])):
                continue
            count = document.get("researchCount", 0)
            if type(count) is not int or count < 0:
                raise ValueError(f"{path}: researchCount must be a nonnegative integer")
            if count <= max_count:
                updated = update_count(source, count + 1)
                selected.append((path, original, updated, count + 1))
            elif next_count is None or count < next_count:
                next_count = count

        if not selected and next_count is not None:
            print(f"No eligible documents at MAX_RESEARCH_COUNT={max_count}. "
                  f"Try MAX_RESEARCH_COUNT={next_count}.", file=sys.stderr)

        for path, original, updated, count in selected:
            write_document(path, original, updated)
            print(json.dumps({"path": path.relative_to(ROOT).as_posix(), "researchCount": count}),
                  flush=True)
    finally:
        os.close(lock)


def main():
    parser = argparse.ArgumentParser(
        description=__doc__,
        epilog="Optionally pipe a JSON array of eligible repo-relative document paths on stdin. "
               "Output is one JSON object per saved increment.",
    )
    parser.add_argument("limit", type=int, help="maximum number of documents to return")
    parser.add_argument("max_research_count", type=int, help="inclusive maximum before incrementing")
    args = parser.parse_args()
    if args.limit < 0 or args.max_research_count < 0:
        parser.error("both arguments must be nonnegative")
    if args.limit == 0:
        return

    try:
        raw_scope = "" if sys.stdin.isatty() else sys.stdin.read().strip()
        scope = None
        if raw_scope:
            scope = json.loads(raw_scope)
            if not isinstance(scope, list) or any(not isinstance(path, str) for path in scope):
                raise ValueError("stdin must be a JSON array of document paths")
        select(args.limit, args.max_research_count, scope)
    except (OSError, ValueError) as error:
        parser.exit(1, f"{parser.prog}: {error}\n")


if __name__ == "__main__":
    main()
