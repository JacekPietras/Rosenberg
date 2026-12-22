---
name: fact-filling
description: Extract, review, and update source-supported facts and guesses in the project's data JSON entries.
---

# Fill facts

Use this skill when asked to add or review `facts` or `guesses` for an entry in `data/`.

## Steps

1. Read `../../../specs/facts.md`, `../../../specs/json-formats.md`, and `../../../specs/person-names.md`. They hold all the rules; do not restate or relax them.
2. Read the complete source entry and its context, including `summary` when present. If no source text or summary is available, report that support cannot be verified.
3. List the family and kin in it, as defined under Relevance in `facts.md`.
4. Add or review facts and guesses for those people and the target places only. Leave everyone else without facts.
5. Check every place name in an assertion, including one in a personal name (`von Rosenberg`; not a `genannt` designation), with `python3 scripts/list_place_variations.py`; do not read `data/places.json` directly. Add a missing place only when its identity and required data are supported under `json-formats.md`; otherwise report it.
6. Run `python3 scripts/lint.py` and review the diff: only intended fact, guess, and place changes, with no duplicates.
7. Report each reviewed or added assertion as described under Verification in `facts.md`.
