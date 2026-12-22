---
name: classification-orchestrator
description: Select Rosenberg documents for classification and apply the classification-family-document skill to each selected file.
---

# Classification orchestrator

1. From the repository root, select files with:

   ```sh
   python3 .agents/skills/classification-orchestrator/scripts/select_documents_for_research.py LIMIT MAX_RESEARCH_COUNT
   ```

   The cutoff is inclusive. Use `2` for fewer than three prior attempts. By default, the selector considers top-level documents labeled only `to review`, in filename order. For a custom scope, pipe a JSON array of eligible repository-relative paths. The selector excludes deleted documents and those with a `Proposed:` label. If the cutoff alone prevents selection, it suggests the lowest higher cutoff. Respect the user's limits.
2. Read [classification-family-document](../classification-family-document/SKILL.md) and apply it directly to each returned path, one at a time. The selector has already incremented and saved `researchCount` before research. Preserve that count through classification, including unresolved or interrupted reviews.
3. For any further selection in the same pass, supply only the remaining eligible paths. Report the classification outcomes and any requested files still pending.
