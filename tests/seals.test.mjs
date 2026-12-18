import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleUrl } from './browser-module.mjs';

const { createSealScreen } = await import(await moduleUrl(new URL('../docs/app/screens/seals.js', import.meta.url)));
const { createMarkupRenderer } = await import(await moduleUrl(new URL('../docs/app/rendering/markup.js', import.meta.url)));
const { createCitationIndex } = await import(await moduleUrl(new URL('../docs/app/data/citations.js', import.meta.url)));

test('seal citations link to the document without linking names in the citation', () => {
  const source = 'Staatsarchiv Wertheim R-US 1300 Mai 17';
  const path = 'data/documents/1300-05-17.json';
  const seal = { person: '[seal-owner]', position: '0.5,0.5', size: 0.1 };
  const owner = { id: 'seal-owner', name: 'Seal Owner' };
  const state = {
    manifest: { documents: [path] },
    documents: new Map([[path, { entries: [{ source, img: [{ seals: [seal] }] }] }]]),
    sealNames: [],
    personRecords: [owner],
    places: [{ id: 'wertheim', name: 'Wertheim' }],
    placePattern: /\bWertheim\b/g,
    deferPersonNameRecognition: true,
  };
  const screen = createSealScreen({
    state,
    markdownLinks: createMarkupRenderer({ state }).markdownLinks,
    recordForSource: createCitationIndex({ state }).recordForSource,
    getDocuments: () => state.documents,
    escapeHtml: (value) => value,
    imageMarkup: () => '',
    urlMarkup: () => '',
  });

  const rendered = screen.renderSealsPage();
  assert.ok(rendered.includes(`<p class="source"><a href="?record=1300-05-17.json">${source}</a></p>`));
  assert.match(rendered, /href="\?person=seal-owner">Seal Owner<\/a>/);
});

test('selected seal filters can be cleared when no seals match', () => {
  const state = { sealNames: ['after:unknown'], sealType: 'full' };
  let saved = 0;
  let rendered = 0;
  const link = {
    dataset: { sealPart: 'after', sealName: 'unknown' },
    addEventListener(type, callback) { if (type === 'click') this.click = callback; },
  };
  const previousDocument = globalThis.document;
  globalThis.document = { querySelectorAll: () => [link], querySelector: () => null };
  try {
    const screen = createSealScreen({ state, savePreferences: () => saved++, rerender: () => rendered++ });
    screen.setupSealHighlight([]);
    let prevented = false;
    link.click({ preventDefault: () => { prevented = true; } });
    assert.equal(prevented, true);
    assert.deepEqual(state.sealNames, []);
    assert.equal(saved, 1);
    assert.equal(rendered, 1);
  } finally {
    globalThis.document = previousDocument;
  }
});
