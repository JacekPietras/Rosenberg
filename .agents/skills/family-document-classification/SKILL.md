---
name: family-document-classification
description: Classify a Rosenberg document by family or relevance using its filename or source citation, and record the research and any proposed labels.
---

# Family document classification

Assess which Rosenberg families a document concerns or whether it is unrelated, record the analysis in its root-level `research`, and propose labels when the evidence supports them.

## Locate and assess the document

1. Resolve the filename under `data/documents/`, or search entry `source` strings and arrays for the exact citation. If multiple documents match, use their text and citations to identify the target; if still ambiguous, report the candidates without editing.
2. Read the complete record, including dates, sources, texts, summaries, and relevant image or seal annotations. Prefer the original German or Latin. If only an archival abstract survives in the record, use it and identify it as the basis of the classification.
3. Read `data/books/ai_2026.json` for the competing families and `data/distinctFamilies.md` for permitted labels.
4. Search for related people, places, titles, offices, and transactions. Use `node scripts/document_label_ranges.mjs <document-filename.json>` or supply a person's full name or ID to find candidate records. Also search source text and name variants: the script can miss relevant records. Read the candidates and compare chronology and relationships to distinguish namesakes. Existing labels and matching names are leads, not proof of a family or identity.
5. Search the web when historical context could distinguish candidates. Prefer archival, scholarly, or official sources and cite them. Explain any conflict with the document's explicit evidence.

## Choose a classification

Compare people, chronology, places, roles, and relationships. A shared surname or place alone is insufficient; keep evidence from separate same-named families distinct. Classify each family whose affairs the record directly documents, including its estates or rights even when its members are not the principal parties. When a document concerns multiple families, propose each supported family label; for example, a record concerning both Mönch and Schenk can receive both labels. Do not propose multiple labels merely to represent uncertain alternatives.

### Shared regions and overlapping place evidence

Regional presence narrows candidates but does not identify a family. `Uissigheim` and Mönch both have Bauland/Odenwald associations; distinguish Schenk using Roßberg/Schenkenschloss and office or service evidence. Lengenfelder, Voit, and Wirt are associated with Rosenberg near Sulzbach, but `Uissigheim` can also appear in Sulzbach records.

Brandenburg includes distinct Rosenburg, Querfurt, Barby, and Bredow-associated groups; a place reference does not establish continuity. The South Bohemian Rožmberks (`Czechia`) held lands in the Austrian Mühlviertel, while the Orsini-Rosenberg and Kamptal families are separate Austrian houses. Use the specific evidence in `ai_2026.json` to distinguish them.

Choose the applicable labels:

- `Uissigheim` for the Bauland/Odenwald von Rosenberg family.
- For another family, use the corresponding label from `data/distinctFamilies.md`, with readable capitalization. Some labels cover multiple families: `Sulzbach` covers the Lengenfelder, Raydenbach, Voit, and Wirt groups. Identify the specific group when possible but use the shared label.
- `Unrelated` when the document mentions a noble person with the Rosenberg surname who is clearly outside `Uissigheim` and the families in `data/distinctFamilies.md`, such as a citizen named for a place called Rosenberg or someone born there. A place association alone does not establish that the person is unrelated.
- `delete` when the document has no relation to a historical Rosenberg family or its kin and does not qualify for `Unrelated`, For example the document only mention "Rosenbach" archive where document is kept, or only mentions Rosenberg region with no relation to noble families. Propose `Proposed: delete`; do not delete or move the document.

`delete` and `Unrelated` are alternatives to family labels, not additional labels for a document classified to a family.

If the evidence does not establish a classification, including whether a person is unrelated or the document has no relevant connection, leave the label unchanged and record the uncertainty in `research`.

## Confidence

For a proposal, set root-level `confidence` to a number from 0 to 1 expressing confidence in the complete set of proposed assignments; for multiple family labels, use the lowest confidence among them and explain the evidence and uncertainty for each in `research`. `0` means no confidence and `1` means certainty. Rough guides: `0.5` indicates substantial competing possibilities, `0.7` a plausible assignment with meaningful uncertainty, and `0.9` strong evidence with few credible alternatives. Reserve values near 1 for unambiguous, well-supported cases. These are judgments, not calibrated probabilities. If the evidence cannot support a proposal, record the uncertainty without assigning confidence.

Relevant traces include, but are not limited to: the same spouse in a record reliably linked to a family; a distinctive office and seat such as Vogt zu Lauda; uncommon estates or places; shared people; and the same identifiable transaction. Check dates, relationships, and context for namesakes and competing families. Common names or places such as Prague and Würzburg alone are weak evidence. Independent corroboration strengthens confidence; contradictions, ambiguous identities, and incomplete sources weaken it. Do not count repeated accounts of the same evidence independently, or treat an existing label alone as proof. For `Unrelated` and `delete`, a missing known connection alone does not prove absence of one.

## Apply and report

- If supported, append a separate `Proposed: XXX` string for each chosen label, preserving existing labels and avoiding duplicates; for example, `["Proposed: Mönch", "Proposed: Schenk"]`. Convert a string label to an array when adding another label. Ignore existing labels when deciding.
- For a proposal, set `confidence` for the complete proposed set as described above. An existing family proposal does not prevent adding another supported family proposal. If an existing proposal conflicts with the evidence or with an exclusive `Unrelated` or `delete` proposal, preserve the existing labels and confidence and report the conflict. If no proposal is made, do not add or change `confidence`.
- Update the root-level `research` string with the strongest evidence, competing attribution, and reasoning for the confidence or unresolved uncertainty. Distinguish the document's statements from inference; refer to useful project records by filename and include material external source URLs. Preserve useful prior research and avoid duplication.
- For a document labeled `to review`, increment root-level `researchCount` before each classification research attempt, including an unresolved reassessment. Treat an absent counter as zero; do not infer earlier attempts from existing research. Do not increment for an ambiguous target.
- Change no other fields. Preserve JSON structure and formatting, validate the JSON, and review the diff.
- Report the file, citation, proposal and confidence or uncertainty, evidence, and edit. Distinguish direct evidence from inference and cite external sources when used.

# Usage of internet is allowed

If you are unsure, but it might be in internet - check it
