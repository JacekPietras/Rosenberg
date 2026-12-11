---
name: categorization-orchestrator
description: Coordinate and track large batches of Rosenberg document family classifications using classification subagents, including evidence checks and resumable progress. Use when asked to orchestrate classification across a document queue, not for classifying a single document.
---

# Categorization orchestrator

Coordinate a large document-classification queue through the `family-document-classification` skill. 
Follow the user's scope, model preference, concurrency limits, 
and any instruction for the coordinator not to read document contents. 
Delegate only when authorized by the user or applicable instructions. 
Keep each agent's assignment to at most 10 documents; 
use smaller batches when requested or research complexity warrants it.

## Set up the queue

- Read the classification skill and applicable project instructions. Have each agent read and follow the classification skill and project rules; ask it to work only on its assigned files and report each result, sources, uncertainty, and validation.
- Snapshot the eligible filenames before dispatch. Apply the user's precise directory, recursion, and label criteria. For the common request for top-level `data/documents/` records with only `to review`, accept either `"label": "to review"` or `"label": ["to review"]`, and exclude records with any other label. Use json query.
- Apply any requested `researchCount` threshold to the snapshot, treating an absent counter as zero recorded attempts; for example, fewer than 3 means `researchCount < 3` or the field is absent. Existing research text does not establish a prior count. Assign each document at most once per pass, even if its incremented count still meets the threshold.
- Track the original snapshot, exact disjoint assignments, completion, failures, and follow-up batches in a resumable manifest outside `data/`. The manifest is operational state, not the source of truth for classifications. Mark a batch assigned only after dispatch succeeds and completed only after the agent confirms its results and edits. Keep in-flight batches separate from unassigned work, and reconcile file state on resume. Do not rely on labels alone to count completed records: an unresolved review retains `to review`.

## Coordinate the research

- Keep available authorized agents working on nonoverlapping batches. Respect any user-selected agent model; do not silently substitute one. When a batch finishes, check the per-file report and use new evidence to revisit directly related records where useful. Distinguish initial reviews from later reassessments in progress counts.
- Encourage agents to investigate uncertain cases before leaving them unresolved: search name and spelling variants, related records and the classification skill's range tool, and archival or scholarly web sources, including full texts when accessible. Record material URLs and specific remaining gaps. Share strong new evidence, such as a distinctive office, kinship, transaction, or authoritative identification, with agents working on related records.
- Check reasoning, not just whether a label was proposed. Shared regional or court context, names, places, later ownership, or a missing connection in an abbreviated abstract alone do not establish attribution or justify deletion. Request a targeted reassessment when a report relies on one of these alone; do not force a recommendation where evidence remains inadequate. A fuller source may resolve an initially uncertain record, so prioritize meaningful additional leads rather than repeating an identical search.
- Preserve the skill's evidence and editing rules, including existing labels, conflict handling, root-level research, and confidence. Labels are separate strings: when adding a proposed label to a string label, convert it to an array, for example `["to review", "Proposed: Franken"]`; never concatenate badges into one comma-separated string. Distinguish a proposal to delete from actually deleting a record.

## Verify and finish

- Reconcile every assigned file against agent reports, check that each reviewed file has research and, where a proposal exists, its associated confidence. Validate JSON and inspect the scoped diff for unintended changes and malformed labels. Avoid running commands that can rename, stage, or otherwise mutate unrelated files.
- Verify each completed review of a `to review` document increments `researchCount` exactly once from its pre-attempt value, including unresolved reviews; do not increment interrupted or unstarted assignments. On resume reconcile the saved pre-attempt value and file state with the agent report before any retry, to avoid double counting.
- Continue until the entire original snapshot has been reviewed, unless the user stops the work or a real limit prevents continuation. When the user requests finishing or a limit is approaching, stop dispatching, collect and validate in-flight work, and persist the exact remaining queue and unfinished batches. Report counts for reviewed, proposed, unresolved, reassessed, and unreviewed separately, along with material source limitations and the manifest location. Never claim an empty queue based only on changed labels.
