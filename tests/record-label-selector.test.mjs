import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleUrl } from './browser-module.mjs';

const { setupRecordLabelSelector } = await import(await moduleUrl(new URL('../docs/app/screens/record-label-selector.js', import.meta.url)));

test('accepting a proposed family clears all proposals and the review label', async () => {
  const path = 'data/documents/example.json';
  const original = { label: ['to review', 'Proposed: Rosenbach', 'proposed: Other', 'Important'], entries: [] };
  const state = { documents: new Map([[path, original]]), canEditDocuments: true, active: 'documents' };
  let click;
  let saved;
  const dialog = { querySelector: () => ({}), addEventListener: () => {} };
  const previousDocument = globalThis.document;
  globalThis.document = { getElementById: () => dialog, addEventListener: (_, handler) => { click = handler; } };
  try {
    setupRecordLabelSelector({ state, repository: { saveDocument: async (savedPath, doc) => { saved = [savedPath, doc]; return {}; } }, rerender: async () => {}, escapeHtml: String });
    const button = { dataset: { confirmProposedLabel: path, proposedLabel: 'Proposed: Rosenbach' }, closest: () => null };
    await click({ target: { closest: (selector) => selector === '[data-confirm-proposed-label]' ? button : null } });
    assert.equal(saved[0], path);
    assert.deepEqual(saved[1].label, ['Important', 'Rosenbach']);
    assert.deepEqual(state.documents.get(path), saved[1]);
  } finally {
    globalThis.document = previousDocument;
  }
});

test('removing review preserves the other labels', async () => {
  const path = 'data/documents/example.json';
  const original = { label: ['to review', 'Uissigheim', 'Proposed: Other'], entries: [] };
  const state = { documents: new Map([[path, original]]), canEditDocuments: true, active: 'documents' };
  let click;
  let saved;
  const dialog = { querySelector: () => ({}), addEventListener: () => {} };
  const previousDocument = globalThis.document;
  globalThis.document = { getElementById: () => dialog, addEventListener: (_, handler) => { click = handler; } };
  try {
    setupRecordLabelSelector({ state, repository: { saveDocument: async (_, doc) => { saved = doc; return {}; } }, rerender: async () => {}, escapeHtml: String });
    const button = { dataset: { removeReviewLabel: path }, closest: () => null };
    await click({ target: { closest: (selector) => selector === '[data-remove-review-label]' ? button : null } });
    assert.deepEqual(saved.label, ['Uissigheim', 'Proposed: Other']);
    assert.deepEqual(state.documents.get(path), saved);
  } finally {
    globalThis.document = previousDocument;
  }
});
