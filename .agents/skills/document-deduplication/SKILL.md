---
name: document-deduplication
description: Find and merge Rosenberg document records that describe the same historical document across different sources, including records with partial dates.
---

# Find and merge duplicate documents

Read `README.md`, `specs/json-formats.md`, and `specs/facts.md` in the repository before reviewing or editing records. Work only in active `data/documents/*.json`; records under `deleted/` and legacy `deleted: true` are excluded from active matches. Do not modify the saved family tree or unrelated data.

## Efficient discovery

Use `python3 .agents/skills/document-deduplication/scripts/find_candidates.py` from the repository root. It builds an in-memory rare-word index and compares records with overlapping dates, including year/month precision, intervals, and unknown trailing year digits. Output ranks shared distinctive words; it is a shortlist, never a judgment of identity. Use `--year 1390` to narrow by the intersection year, `--file 1390.json` for one document, and `--offset 50 --limit 50` to page through results. Choose a bounded batch for a broad request, then continue by pages or year as appropriate. Do not save an automated queue or report in the repository.

The index ignores very common words, requires at least two shared indexed words, and excludes undated `9999` and unsupported dates (listed in its output). It can miss translations, spelling variants, short texts, date conflicts and undated records; rare shared words can be misleading. For a requested file, also search its citations, distinctive names, places, transaction details, variant spellings and relevant dates with `rg`, including partial or conflicting dates and undated records when evidence warrants. Manually examine promising records even if the script misses them. Explain coverage and limitations; never claim all duplicates were found from the shortlist. The index never writes data.

## Decide identity

Read each entire candidate and compare original text or archival abstracts, citations, date and precision, parties and roles, transaction, property, place, institutional context, seals and other distinctive details. Consult linked sources when needed and available. Matching dates, names, places, titles, people, events or a shared archive collection alone do not prove the same physical historical document: related documents, copies, drafts and separate instruments can describe the same event. Merge when the evidence establishes that entries describe the same historical instrument, including different transcriptions or catalogues of that instrument. Preserve separate records and report uncertainty or contradictions when identity is not established; do not treat an interval overlap as resolving a conflicting date.

## Merge and verify

- Select a survivor using supported date precision and existing paths/references. Preserve the best supported document date without inventing precision; investigate conflicting dates. Check both active and deleted filename collisions and project references before renaming or deleting. Update references that unambiguously identify the survivor; report unresolved references. Respect filename normalization conventions and avoid overwriting files.
- Append all source entries to the survivor, retaining original citations, URLs, source text, translations, images, seal annotations and entry-specific metadata verbatim. Keep distinct sources as distinct entries. Do not combine source texts or discard differing citations. Account for document-level `transcribed`, `place`, labels, confidence, research, researchCount, and other metadata; reconcile only when supported and representable without misattribution. If a document-level field cannot safely represent both sources, leave records separate and explain the issue.
- Combine document-level facts and guesses without duplicating equivalent assertions; retain distinct supported assertions and uncertainty. Check every moved assertion against its source and preserve explicit dates. When the enclosing date changes, ensure its inherited date remains supported; add an explicit date where appropriate without inventing precision. Follow `specs/facts.md` when reviewing or changing assertions. Regenerate or omit stale generated `mention` as appropriate. Do not discard conflicting facts or metadata merely to force a merge.
- After preserving all material and resolving references, hard-delete the redundant active file; do not archive it under `deleted/`, where archive lookup would still treat it as a separate document. Inspect the diff and validate JSON. Run `python3 scripts/lint.py` as required by the facts rules; the linter may rewrite, rename and stage unrelated files, so inspect its effects and preserve pre-existing user changes, undoing only unrelated effects it caused. If it cannot safely complete, report that and use targeted checks.

Report merged filenames, evidence for each identification, dates and any unresolved candidates, conflicts, references or validation limits. Leave uncertain pairs separate.
