---
name: classification-family-document
description: Classify a Rosenberg document by family or relevance using its filename or source citation, and record the research and any proposed labels.
---

# Family document classification

Assess which Rosenberg families a document concerns or whether it is unrelated, record the analysis in its root-level `research`, and propose labels when the evidence supports them.

## Locate and assess the document

1. Resolve the filename under `data/documents/`, or search entry `source` strings and arrays for the exact citation. If multiple documents match, use their text and citations to identify the target; if still ambiguous, report the candidates without editing.
2. Read the complete record, including dates, sources, texts, summaries, and relevant image or seal annotations. Prefer the original German or Latin. If only an archival abstract survives in the record, use it and identify it as the basis of the classification.
3. Read `data/books/ai_2026.json` for the competing families and `data/distinctFamilies.md` for permitted labels.
4. Start with the clue most likely to distinguish the families, such as a named spouse, an office and seat, or an unusual estate or transaction. Open the full entries for promising hits and compare dates, roles, and relationships. Search further while another query could resolve a competing attribution or change confidence.

## Search tools

Use every relevant search method the attribution needs. Start with the tool best suited to the strongest clue, then combine local passage search, semantic search, web search, and archive scripts as needed to verify evidence or resolve competing attributions. A hit from one tool can supply the name, place, or citation to query with another.

### Project sources

Run the commands that fit the available clues from the repository root. `research.py` searches active documents, books, and notes and returns citations and entry pointers.

- **An office, estate, or transaction with distinctive keywords.** Run `python3 scripts/research.py search 'Vogt zu Lauda'` for a ranked shortlist of entries containing those terms, even when they appear apart.
- **A person whose name may be spelled differently.** Run `python3 scripts/research.py search --name 'Kunz von Rosenberg'` for ranked matches that include known variants and similar spellings.
- **One or more known phrases to trace across records.** Run `python3 scripts/research.py follow 'zu Klingenberg' 'zu Clingenberg'` for every entry containing either phrase, in date order.

Use `search` for distinctive terms, `--name` for historical name variants, and `follow` to check known spellings of a phrase in one pass. Narrow broad searches with `--from` and `--to` when the chronology supports it. If an attested person’s label ranges would help locate related records, run `node scripts/document_label_ranges.mjs <document-filename.json>`.

For paraphrases or cross-language matches, use the local vector index when the research environment is available. Start with the relevant years to limit new embeddings and check `semantic_results` alongside `results`.

```sh
.cache/research/venv/bin/python scripts/research.py search \
  'sureties for a sale of Boxberg' --semantic --from 1400 --to 1450
```

### Remote archive catalogs and web

**Use the standard web search tool whenever it can help identify the document or distinguish candidate families.** Web search is recommended and can be the first remote search. Search for citations or shelfmarks to locate catalog entries and scans, or combine a name with an office, estate, or place to find corroborating sources. Prefer archival, scholarly, and official sources.

Use the archive scripts when the cited archive or a likely collection could supply related records. Run the relevant script from the repository root with `--list-only` to gather evidence without importing records.

| Archive | Search script |
| --- | --- |
| Arcinsys Hessen | `scripts/archive_search/search_arcinsys_hessen.py` |
| GDA Bayern | `scripts/archive_search/search_gda_bayern.py` |
| Landesarchiv Baden-Württemberg | `scripts/archive_search/search_landesarchiv_bw.py` |
| Landesarchiv Nordrhein-Westfalen | `scripts/archive_search/search_landesarchiv_nrw.py` |
| Monasterium | `scripts/archive_search/search_monasterium.py` |
| Regesta Imperii | `scripts/archive_search/search_regesta_imperii.py` |

```sh
python3 scripts/archive_search/search_landesarchiv_bw.py 'Konrad von Rosenberg' --list-only
```

Search the recorded full name or distinctive office and place first. Try relevant spelling variants when the first query leaves the attribution unresolved. Keep the scripts’ request delays and search each archive sequentially.

Use direct catalog lookup when you have a known shelfmark. Open the sources behind promising hits and cite material source URLs in `research`.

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
