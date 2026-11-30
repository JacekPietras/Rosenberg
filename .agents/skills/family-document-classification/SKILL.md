---
name: family-document-classification
description: Classify a Rosenberg document by family or relevance using its filename or source citation, and record the research and any proposed label.
---

# Family document classification

Assess which Rosenberg family a document concerns or whether it is unrelated, record the analysis in its root-level `research`, and propose a label when the evidence supports one.

## Locate and assess the document

1. Resolve the filename under `data/documents/`, or search entry `source` strings and arrays for the exact citation. If multiple documents match, use their text and citations to identify the target; if still ambiguous, report the candidates without editing.
2. Read the complete record, including dates, sources, texts, summaries, and relevant image or seal annotations. Prefer the original German or Latin. If only an archival abstract survives in the record, use it and identify it as the basis of the classification.
3. Read `data/books/ai_2026.json` for the competing families and `data/distinctFamilies.md` for permitted labels.
4. Search for related people, places, titles, offices, and transactions. Use `node scripts/document_label_ranges.mjs <document-filename.json>` or supply a person's full name or ID to find candidate records. Also search source text and name variants: the script can miss relevant records. Read the candidates and compare chronology and relationships to distinguish namesakes. Existing labels and matching names are leads, not proof of a family or identity.
5. Search the web when historical context could distinguish candidates. Prefer archival, scholarly, or official sources and cite them. Explain any conflict with the document's explicit evidence.

## Choose a classification

Compare people, chronology, places, roles, and relationships. A shared surname or place alone is insufficient; keep evidence from separate same-named families distinct. Classify the family whose affairs the record most directly documents, including its estates or rights even when its members are not the principal parties.

### Shared regions and overlapping place evidence

Regional presence narrows candidates but does not identify a family. `Franken` and Mönch both have Bauland/Odenwald associations; distinguish Schenk using Roßberg/Schenkenschloss and office or service evidence. Lengenfelder, Raydenbach, Voit, and Wirt are associated with Rosenberg near Sulzbach, but `Franken` can also appear in Sulzbach records.

Brandenburg includes distinct Rosenburg, Querfurt, Barby, and Bredow-associated groups; a place reference does not establish continuity. The South Bohemian Rožmberks (`Czechia`) held lands in the Austrian Mühlviertel, while the Orsini-Rosenberg and Kamptal families are separate Austrian houses. Use the specific evidence in `ai_2026.json` to distinguish them.

Choose one label:

- `Franken` for the Bauland/Odenwald von Rosenberg family.
- For another family, use the corresponding label from `data/distinctFamilies.md`, with readable capitalization. Some labels cover multiple families: `Sulzbach` covers the Lengenfelder, Raydenbach, Voit, and Wirt groups. Identify the specific group when possible but use the shared label.
- `Unrelated` when the document mentions a person with the Rosenberg surname who is clearly outside `Franken` and the families in `data/distinctFamilies.md`, such as a villager named for a place called Rosenberg or someone born there. A place association alone does not establish that the person is unrelated.
- `delete` when the document has no relation to a historical Rosenberg family or its kin and does not qualify for `Unrelated`. Propose `Proposed: delete`; do not delete or move the document.

If the evidence does not establish a classification, including whether a person is unrelated or the document has no relevant connection, leave the label unchanged and record the uncertainty in `research`.

## Apply and report

- If supported, append `Proposed: XXX` with the chosen label, preserving existing labels and avoiding duplicates. Ignore existing labels when deciding.
- Update the root-level `research` string with the strongest evidence, competing attribution, and reasoning or unresolved uncertainty. Distinguish the document's statements from inference; refer to useful project records by filename and include material external source URLs. Preserve useful prior research and avoid duplication.
- Change no other fields. Preserve JSON structure and formatting, validate the JSON, and review the diff.
- Report the file, citation, proposed family or uncertainty, evidence, and edit. Distinguish direct evidence from inference and cite external sources when used.
