#!/usr/bin/env node
import { readFile, readdir } from 'node:fs/promises';
import { dirname, basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLabelRangeContext } from './label_range_context.mjs';
import { createDocumentRenderer } from '../docs/app/screens/documents.js';

process.stdout.on('error', (error) => {
  if (error.code === 'EPIPE') process.exit(0);
  throw error;
});

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFile(join(root, path), 'utf8');
const input = process.argv[2];
if (!input || process.argv.length !== 3) {
  console.error('Usage: node scripts/document_label_ranges.mjs <document filename.json | person name | person ID>');
  process.exit(1);
}

try {
  const filename = basename(input);
  const byDocument = filename.endsWith('.json');
  const path = byDocument ? `data/documents/${filename}` : 'data/documents/__person_search__.json';
  const { documents, state } = await loadLabelRangeContext(root);
  if (byDocument && !documents.has(path)) throw new Error(`Document not found: ${path}`);
  const normalize = (value) => String(value).replace(/ß/g, 'ss').replace(/ſ/g, 's')
    .normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, '');
  if (!byDocument) {
    if (!normalize(input)) throw new Error('Person name must contain a letter or digit.');
    state.searchIncludeGivenNames = true;
    state.searchIncludeUnclassified = true;
    state.searchNameKey = normalize;
    documents.set(path, { mention: [{ person: input }] });
  }
  const renderer = createDocumentRenderer({ state });
  const rows = await renderer.reviewNameLabelData(documents.get(path), path);
  if (!rows.length) console.log('No label date ranges found.');
  for (const { name, labels } of rows) {
    console.log(`${name}:`);
    for (const { label, years, titleMatch, paths } of labels) {
      const markers = [titleMatch && 'matching title'].filter(Boolean);
      console.log(`  ${label}${years ? ` [${years}]` : ''}${markers.length ? ` (${markers.join(', ')})` : ''}`);
      for (const sourcePath of paths.sort()) console.log(`    ${sourcePath}`);
    }
  }
  if (!byDocument) {
    const query = normalize(state.people.find((person) => person.id === input)?.name || input);
    const peopleById = new Map(state.people.map((person) => [person.id, person.name]));
    const matches = (entry) => [...(entry.mention || []), ...(entry.facts || []), ...(entry.guesses || [])]
      .some((item) => ['person', 'of'].some((field) => normalize(peopleById.get(item?.[field]) || item?.[field] || '') === query));
    const books = (await readdir(join(root, 'data/books'))).filter((name) => name.endsWith('.json')).sort();
    const found = [];
    for (const book of books) {
      const record = JSON.parse(await read(`data/books/${book}`));
      for (const [index, entry] of (record.entries || []).entries()) {
        if (matches(entry)) found.push(`  data/books/${book} — entry ${index + 1}${entry.title || entry.subheading ? `: ${entry.title || entry.subheading}` : ''}`);
      }
    }
    if (found.length) console.log(`Book entries:\n${found.join('\n')}`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
