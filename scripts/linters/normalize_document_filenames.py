#!/usr/bin/env python3
"""Warn about document filenames and normalize numeric suffixes."""

import re
import subprocess
import sys
from collections import defaultdict
from itertools import count
from pathlib import Path
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[2]
FILENAME = re.compile(r"([0-9]{4}(?:-[0-9]{2}(?:-[0-9]{2})?)?)(?:_([0-9]+))?\.json\Z")


def normalize(directory):
    groups = defaultdict(list)
    reserved = {path.name for path in (directory / "deleted").glob("*.json")}
    warnings = 0
    for path in sorted(directory.glob("*.json")):
        if not path.is_file():
            continue
        match = FILENAME.fullmatch(path.name)
        if not match:
            print(f"{path}: warning: invalid document filename")
            warnings += 1
            continue
        date, suffix = match.groups()
        groups[date].append((path, suffix))

    for date, members in sorted(groups.items()):
        if not any(suffix is not None for _, suffix in members):
            continue
        members.sort(key=lambda item: (-1 if item[1] is None else int(item[1]), item[0].name))
        available = (name for index in count(1) if (name := f"{date}_{index}.json") not in reserved)
        targets = {directory / next(available) for _ in members}
        existing = {path for path, _ in members}
        missing = sorted(targets - existing, key=lambda path: int(FILENAME.fullmatch(path.name).group(2)))
        displaced = [path for path, _ in reversed(members) if path not in targets]
        moves = list(zip(displaced, missing))
        sources = {source for source, _ in moves}
        if any(target.exists() and target not in sources for _, target in moves):
            print(f"{directory / date}: error: cannot normalize filenames: destination exists")
            return warnings, False
        # Stage every source before assigning destinations, so overlapping names
        # never overwrite another document.
        if moves:
            with TemporaryDirectory(prefix=".document-renames-", dir=directory) as temporary:
                staged = []
                try:
                    for index, (source, target) in enumerate(moves):
                        temp = Path(temporary) / str(index)
                        source.rename(temp)
                        staged.append((source, target, temp))
                    for source, target, temp in staged:
                        temp.rename(target)
                except OSError:
                    for source, target, temp in reversed(staged):
                        if not temp.exists() and target.exists():
                            target.rename(temp)
                    for source, _, temp in staged:
                        if temp.exists():
                            temp.rename(source)
                    raise
            for source, target in moves:
                print(f"Renamed {source} -> {target}")
            # Include old names only when they are tracked; an untracked old
            # name disappears during the move and cannot be passed to git add.
            old_paths = [f":(literal){source.name}" for source, _ in moves]
            tracked = subprocess.run(
                ["git", "ls-files", "-z", "--", *old_paths], cwd=directory,
                capture_output=True, check=False,
            )
            if tracked.returncode:
                print(f"{directory}: error: cannot inspect renamed files in Git: "
                      f"{tracked.stderr.decode(errors='replace').strip()}")
                return warnings, False
            tracked_names = tracked.stdout.decode().split("\0")
            paths = {f":(literal){target.name}" for _, target in moves}
            paths.update(f":(literal){name}" for name in tracked_names if name)
            staged = subprocess.run(
                ["git", "add", "-A", "--", *sorted(paths)], cwd=directory,
                capture_output=True, text=True, check=False,
            )
            if staged.returncode:
                print(f"{directory}: error: cannot stage renamed files: {staged.stderr.strip()}")
                return warnings, False
    return warnings, True


def main():
    warnings, success = normalize(ROOT / "data/documents")
    print(f"Checked document filenames: {warnings} warning(s).")
    return 0 if success else 1


if __name__ == "__main__":
    sys.exit(main())
