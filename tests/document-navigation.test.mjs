import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleUrl } from './browser-module.mjs';

const { documentAtMarker } = await import(await moduleUrl(new URL('../docs/app/components/document-navigation.js', import.meta.url)));
const { createTabs } = await import(await moduleUrl(new URL('../docs/app/components/tabs.js', import.meta.url)));
const { parseRoute } = await import(await moduleUrl(new URL('../docs/app/state/route.js', import.meta.url)));
const { renderActiveScreen } = await import(await moduleUrl(new URL('../docs/app/screens/router-view.js', import.meta.url)));
const { createDataLoader } = await import(await moduleUrl(new URL('../docs/app/data/loader.js', import.meta.url)));

test('finds the current document across boundaries and layout changes', () => {
  const positions = [200, 400, 800];
  const targets = positions.map((_, index) => ({ element: { getBoundingClientRect: () => ({ top: positions[index] }) }, index }));
  assert.equal(documentAtMarker([]), null);
  assert.equal(documentAtMarker(targets).index, 0);
  positions.splice(0, 3, -100, 160, 500);
  assert.equal(documentAtMarker(targets).index, 1);
  positions.splice(0, 3, -500, -300, -1);
  assert.equal(documentAtMarker(targets).index, 2);
});

test('measures logarithmically many cards', () => {
  let measurements = 0;
  const targets = Array.from({ length: 4096 }, (_, index) => ({ element: { getBoundingClientRect: () => { measurements++; return { top: index }; } }, index }));
  assert.equal(documentAtMarker(targets, 2048).index, 2048);
  assert.ok(measurements <= 13);
});

test('a document URL renders one record and the Documents tab renders the collection', async (t) => {
  const record = 'data/documents/1466-02-17_1.json';
  const other = 'data/documents/1466-02-17_2.json';
  const hash = '#entry-data-documents-1466-02-17-1-json-0';
  const legacyUrl = new URL(`http://localhost:8000/docs/?tab=documents&record=${encodeURIComponent(record)}${hash}`);
  assert.equal(parseRoute(legacyUrl).record, record);
  assert.equal(parseRoute(legacyUrl).hash, hash.slice(1));
  const url = new URL('http://localhost:8000/docs/?record=1466-02-17_1.json');
  const route = parseRoute(url);
  assert.equal(route.active, 'documents');
  assert.equal(route.record, record);
  const state = {
    active: route.active,
    navigationRecord: route.record,
    record: route.record,
    lastRenderedDocumentsYear: null,
    manifest: { books: [], documents: [record, other] },
    documents: new Map([[record, { year: 1466 }], [other, { year: 1466 }]]),
  };
  const content = { innerHTML: '', querySelectorAll: () => [] };
  const status = { textContent: '', classList: { remove() {} } };
  let entryHash;
  const render = () => renderActiveScreen({
    state, content, status,
    visibleRecordPaths: (paths) => paths,
    renderYearSidebar: () => '<aside>Year and label filters</aside>',
    renderDocument: (doc, path) => `<article>${path}</article>`,
    renderDocumentWithPersonLinks: (doc, path) => `<article>${path}</article>`,
    documentYear: (doc) => doc?.year,
    setupSealAnnotations() {},
    restoreRecord() {},
    setupYearHighlight() {},
    scrollToEntryHash: () => { entryHash = route.hash; },
  });
  await render();
  assert.equal(content.innerHTML, `<article>${record}</article>`);
  assert.equal(entryHash, '');

  state.documents.get(record).deleted = true;
  await render();
  assert.equal(content.innerHTML, '');
  assert.equal(status.textContent, 'Document unavailable.');

  state.documents.get(record).deleted = false;
  const previousGlobals = { document: globalThis.document, location: globalThis.location, history: globalThis.history };
  t.after(() => Object.assign(globalThis, previousGlobals));
  let nextUrl, renderResult;
  const tabsElement = { innerHTML: '' };
  const links = ['books', 'documents'].map((path) => ({
    dataset: { path },
    href: new URL(`?tab=${path}`, url).href,
    addEventListener(_, click) { this.click = click; },
  }));
  const [booksLink, documentsLink] = links;
  Object.assign(globalThis, {
    document: { querySelector: (selector) => selector === '#tabs' ? tabsElement : { innerHTML: '' }, querySelectorAll: () => links },
    location: url,
    history: { replaceState: (_, __, path) => { nextUrl = path; } },
  });
  createTabs({
    state, escapeHtml: String, clearScreenCaches() {}, savePreferences() {},
    rerender: () => { renderResult = render(); },
  }).render();
  assert.match(tabsElement.innerHTML, /<a [^>]*href="\?tab=books"[^>]*>Books<\/a>/);
  for (const modifier of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
    booksLink.click({ button: 0, ...modifier, preventDefault: () => assert.fail('Let the browser follow a modified click') });
  }
  assert.equal(nextUrl, undefined);
  assert.equal(state.navigationRecord, record);
  let prevented = false;
  documentsLink.click({ button: 0, preventDefault: () => { prevented = true; } });
  await renderResult;
  assert.equal(prevented, true);
  assert.equal(nextUrl, 'http://localhost:8000/docs/?tab=documents');
  assert.match(content.innerHTML, /Year and label filters/);
  assert.ok(content.innerHTML.includes(`<article>${record}</article>`));
  assert.ok(content.innerHTML.includes(`<article>${other}</article>`));
});

test('the loader fetches only the sources requested by Documents and Seals', async () => {
  const record = 'data/documents/1466-02-17_1.json';
  const other = 'data/documents/1466-02-17_2.json';
  const book = 'data/books/example.json';
  const paths = [record, other, book];
  const state = { active: 'documents', navigationRecord: record, recordLabels: [], sealNames: [] };
  const batches = [];
  const renders = [];
  const loader = createDataLoader({
    state,
    repository: {
      getRepositoryFiles: async ({ seals } = {}) => seals ? { files: paths, sealPaths: [other] } : paths,
      getText: async () => '[]',
      getJsonBatch: async (requested) => {
        batches.push(requested);
        return new Map(requested.map((path) => [path, {}]));
      },
      isLocalServer: async () => false,
    },
    parsePeople: JSON.parse, parsePlaces: JSON.parse,
    buildPersonPattern: () => [], buildPlacePattern: () => null, bookSortYear: () => 0,
    recordHasMissingSource: () => false, recordHasMissingUrl: () => false, distinctFamilies: new Set(),
    savePreferences() {}, renderTabs() {},
    renderActive: () => { renders.push([...state.documents.keys()]); },
  });
  await loader.loadAll();
  assert.deepEqual(batches, [[record]]);
  assert.deepEqual(renders, [[record]]);
  assert.equal(state.focusedSourcesOnly, true);
  assert.deepEqual(state.hiddenRecordLabels, []);

  state.navigationRecord = null;
  state.hiddenRecordLabels = ['distinct'];
  await loader.loadAll();
  assert.deepEqual(batches, [[record], paths]);
  assert.deepEqual(renders, [[record], paths]);
  assert.equal(state.focusedSourcesOnly, false);
  assert.deepEqual(state.hiddenRecordLabels, ['distinct']);

  state.active = 'seals';
  await loader.loadAll();
  assert.deepEqual(batches.at(-1), [other]);
  assert.deepEqual(renders.at(-1), [other]);
  assert.equal(state.sealSourcesOnly, true);

  state.active = 'map';
  await loader.loadAll();
  assert.deepEqual(batches.at(-1), paths);
  assert.equal(state.sealSourcesOnly, false);
});
