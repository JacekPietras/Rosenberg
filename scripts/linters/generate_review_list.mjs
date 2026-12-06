#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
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
const contents = paths.map((path) => `${path.split('/').pop()}\n`).join('');
await writeFile(resolve(root, 'to_review.txt'), contents);
console.log(`Updated to_review.txt: ${paths.length} document(s).`);

const easyPath = resolve(root, 'to_categorize_easy.txt');
let easyContents;
try {
  easyContents = await readFile(easyPath, 'utf8');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
if (easyContents !== undefined) {
  const reviewNames = new Set(paths.map((path) => path.split('/').pop()));
  const filtered = easyContents.split(/(?<=\n)/u).filter((line) => reviewNames.has(line.trim())).join('');
  if (filtered !== easyContents) await writeFile(easyPath, filtered);
}
