#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDocumentRenderer } from '../../docs/app/screens/documents.js';
import { loadLabelRangeContext } from '../label_range_context.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const { documents, state } = await loadLabelRangeContext(root);
const renderer = createDocumentRenderer({ state });
const paths = [];
for (const [path, doc] of documents) {
  const labels = Array.isArray(doc.label) ? doc.label : [doc.label];
  if (!labels.some((label) => String(label || '').trim().toLowerCase() === 'to review')) continue;
  const rows = await renderer.reviewNameLabelData(doc, path);
  if (rows.some(({ name }) => /\bvon\s+(?:Rosenberg|Uissigheim)\b/iu.test(name))) paths.push(path);
}
const contents = '# Documents to review\n\nDocuments labeled `to review` whose label ranges include a person named von Rosenberg or von Uissigheim.\n\n'
  + paths.map((path) => `- [${path.split('/').pop()}](${path})\n`).join('');
await writeFile(resolve(root, 'to-review.md'), contents);
console.log(`Updated to-review.md: ${paths.length} document(s).`);
