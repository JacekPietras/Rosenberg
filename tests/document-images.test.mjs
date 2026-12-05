import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { recordHasImages } from '../docs/app/screens/document-images.js';

test('documents have images when any entry has a non-deleted image with a source', () => {
  assert.equal(recordHasImages({ entries: [{ img: [{ src: 'removed.jpg', deleted: true }] }, { img: [{ src: 'image.jpg' }] }] }), true);
  assert.equal(recordHasImages({ entries: [{ img: [{ src: 'removed.jpg', deleted: true }, { src: '' }] }] }), false);
  assert.equal(recordHasImages({ entries: [{}, { img: 'legacy.jpg' }] }), true);
  assert.equal(recordHasImages({ entries: [] }), false);
});
