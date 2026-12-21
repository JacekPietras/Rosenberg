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
- Before assigning or researching any new batch, run `python3 .agents/skills/categorization-orchestrator/scripts/select_documents_for_research.py LIMIT MAX_RESEARCH_COUNT` from the repository root. The second argument is the inclusive maximum before incrementing, so pass `2` for a request for fewer than three prior attempts. The selector saves one increment per selected document and returns JSON Lines with each path and its saved count. Only dispatch paths returned by the selector.
- By default the selector uses top-level documents labeled only `to review`, in filename order. Existing `Proposed:` labels exclude documents from selection in both default and explicit scopes. When the cutoff is the only reason the requested scope returns an empty selection, the selector suggests the lowest higher cutoff on standard error. Use a higher cutoff when the user's scope allows it. Snapshot the requested scope when managing a queue across batches. Pipe a JSON array of eligible repository-relative paths to enforce custom directory, recursion, or label criteria, or to restrict a later batch to the remaining paths. Apply the user's precise scope when building that array. Exclude previously selected paths from later batches in the same pass, even when their new counts still qualify. Use `[]` for an empty scope.
- Save selector output to the resumable manifest outside `data/` before dispatch. Keep the original queue, pending selections, exact assignments, completions, failures, and remaining paths. Mark a batch assigned after dispatch succeeds and completed after the agent confirms its results and edits. An unresolved review retains `to review`.

## Coordinate the research

- Tell agents the selector already incremented `researchCount` for their assignments. This takes the place of the classification skill's completion-time increment. Agents preserve the saved count whether the review yields a proposal, remains unresolved, or is interrupted.
- Keep available authorized agents working on nonoverlapping batches. Respect any user-selected agent model; do not silently substitute one. When a batch finishes, check the per-file report and use new evidence to revisit directly related records where useful. Distinguish initial reviews from later reassessments in progress counts.
- Encourage agents to investigate uncertain cases before leaving them unresolved: search name and spelling variants, related records and the classification skill's range tool, and archival or scholarly web sources, including full texts when accessible. Record material URLs and specific remaining gaps. Share strong new evidence, such as a distinctive office, kinship, transaction, or authoritative identification, with agents working on related records.
- Check reasoning, not just whether a label was proposed. Shared regional or court context, names, places, later ownership, or a missing connection in an abbreviated abstract alone do not establish attribution or justify deletion. Request a targeted reassessment when a report relies on one of these alone; do not force a recommendation where evidence remains inadequate. A fuller source may resolve an initially uncertain record, so prioritize meaningful additional leads rather than repeating an identical search.
- Preserve the skill's evidence and editing rules, including existing labels, conflict handling, root-level research, and confidence. Labels are separate strings: when adding a proposed label to a string label, convert it to an array, for example `["to review", "Proposed: Uissigheim"]`; never concatenate badges into one comma-separated string. Distinguish a proposal to delete from actually deleting a record.

## Verify and finish

- Reconcile every assigned file against agent reports, check that each reviewed file has research and, where a proposal exists, its associated confidence. Validate JSON and inspect the scoped diff for unintended changes and malformed labels. Avoid running commands that can rename, stage, or otherwise mutate unrelated files.
- Verify that assigned documents retain the counts returned by the selector. Resume unfinished selections from the manifest using the saved counts. If selection fails partway through, reconcile the emitted paths and saved counters before selecting again. Each new selection represents a new recorded attempt.
- Continue until the entire original snapshot has been reviewed, unless the user stops the work or a real limit prevents continuation. When the user requests finishing or a limit is approaching, stop dispatching, collect and validate in-flight work, and persist the exact remaining queue and unfinished batches. Report counts for reviewed, proposed, unresolved, reassessed, and unreviewed separately, along with material source limitations and the manifest location. Never claim an empty queue based only on changed labels.
