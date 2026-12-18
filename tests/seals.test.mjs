import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleUrl } from './browser-module.mjs';

const { createSealScreen } = await import(await moduleUrl(new URL('../docs/app/screens/seals.js', import.meta.url)));
const { createMarkupRenderer } = await import(await moduleUrl(new URL('../docs/app/rendering/markup.js', import.meta.url)));
const { createCitationIndex } = await import(await moduleUrl(new URL('../docs/app/data/citations.js', import.meta.url)));
const { setupSealAnnotations } = await import(await moduleUrl(new URL('../docs/app/components/seal-annotations.js', import.meta.url)));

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

test('seal owner labels render immediately and share one recognition request across filters', async () => {
  const path = 'data/documents/1300-05-17.json';
  const label = 'Hans von Rosenberg';
  const seal = { person: label, position: '0.5,0.5', size: 0.1, type: 'full' };
  const state = {
    active: 'seals', sealNames: [], manifest: { documents: [path] },
    documents: new Map([[path, { entries: [{ img: [{ seals: [seal, seal] }] }] }]]),
  };
  let releaseLinks;
  const requested = [];
  const screen = createSealScreen({
    state, escapeHtml: String, urlMarkup: () => '', imageMarkup: () => '',
    titleMarkup: (title) => state.documentPersonNameLookup(title)?.html || title,
    getDocuments: () => state.documents,
    requestOwnerLinks: (texts) => {
      requested.push(texts);
      return new Promise((resolve) => { releaseLinks = resolve; });
    },
  });
  const initial = screen.renderSealsPage();
  assert.equal((initial.match(/>Hans von Rosenberg<\/h3>/g) || []).length, 2);
  const heading = { dataset: { sealOwner: label }, innerHTML: label };
  const content = { querySelectorAll: () => [heading] };
  screen.setupSealOwnerLinks(content);
  state.sealType = 'none';
  screen.renderSealsPage();
  screen.setupSealOwnerLinks(content);
  await Promise.resolve();
  assert.deepEqual(requested, [[label]]);
  const linked = `<a href="?person=hans">${label}</a>`;
  releaseLinks([[label, { html: linked }]]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(heading.innerHTML, linked);
  state.sealType = 'full';
  assert.equal(screen.renderSealsPage().split(linked).length - 1, 2);
});

test('loading and resizing a seal image updates only its own crop', (t) => {
  const previous = { document: globalThis.document, window: globalThis.window, ResizeObserver: globalThis.ResizeObserver };
  t.after(() => Object.assign(globalThis, previous));
  const mockCropImage = () => {
    const crop = {
      clientWidth: 224, clientHeight: 224, classList: { remove() {} },
      dataset: { sealX: '0.5', sealY: '0.5', sealSize: '0.1', sealWidth: '0', sealWideningRotation: '0', sealRotation: '0' },
    };
    const image = {
      closest: () => crop,
      addEventListener: (_, listener) => { image.load = listener; },
      removeEventListener: () => { image.load = undefined; },
    };
    return { image, crop };
  };
  const first = mockCropImage();
  const second = mockCropImage();
  let resize;
  let disconnected = false;
  globalThis.ResizeObserver = class {
    constructor(callback) { resize = callback; }
    observe() {}
    disconnect() { disconnected = true; }
  };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  globalThis.document = { querySelectorAll: (selector) => selector === '.seal-crop img' ? [first.image, second.image] : [] };
  const updated = [];
  const state = {};
  setupSealAnnotations({ state, position: (image) => updated.push(image) });
  Object.assign(first.image, { naturalWidth: 500, naturalHeight: 400 });
  first.image.load();
  Object.assign(second.image, { naturalWidth: 600, naturalHeight: 400 });
  second.image.load();
  resize([{ target: first.crop }]);
  assert.deepEqual(updated, [first.image, second.image, first.image]);
  state.sealMarkerCleanup();
  assert.equal(first.image.load, undefined);
  assert.equal(disconnected, true);
});
