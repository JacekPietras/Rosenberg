import assert from 'node:assert/strict';
import test from 'node:test';
import { hasProposedLabelFilter, meetsConfidenceThreshold, confidencePercentage } from '../docs/app/screens/document-confidence.js';
import { createDocumentRenderer } from '../docs/app/screens/documents.js';

test('confidence threshold applies only to included proposed labels and keeps missing values', () => {
  const selected = ['to review', 'proposed: uissigheim'];
  assert.equal(hasProposedLabelFilter(selected), true);
  assert.equal(hasProposedLabelFilter(['to review', 'uissigheim']), false);
  assert.equal(meetsConfidenceThreshold({ confidence: 0.49 }, selected, 50), false);
  assert.equal(meetsConfidenceThreshold({ confidence: 0.5 }, selected, 50), true);
  assert.equal(meetsConfidenceThreshold({}, selected, 100), true);
  assert.equal(meetsConfidenceThreshold({ confidence: 0 }, [], 100), true);
  assert.equal(meetsConfidenceThreshold({ confidence: 0 }, selected, 0), true);
});

test('document cards display a present confidence percentage including zero', () => {
  const renderer = createDocumentRenderer({
    state: { active: 'documents' }, escapeHtml: String, inlineMarkup: String,
    documentTitle: () => 'Document', documentYear: () => '', formatDate: String, entryAnchor: () => '', distinctFamilies: new Set(),
  });
  const render = (confidence) => renderer.renderDocument({ label: 'Proposed: Uissigheim', confidence, entries: [] }, 'data/documents/test.json', 0);
  assert.match(render(0.755), /Confidence: 76%/);
  assert.match(render(0), /Confidence: 0%/);
  assert.doesNotMatch(render(undefined), /Confidence:/);
  assert.equal(confidencePercentage({ confidence: 1 }), 100);
});
