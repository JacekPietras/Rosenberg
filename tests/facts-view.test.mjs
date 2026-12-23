import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// Load the viewer's browser ES modules without a Node package manifest.
import { moduleUrl } from './browser-module.mjs';

const { renderFactsView } = await import(await moduleUrl(new URL('../docs/app/components/facts_view.js', import.meta.url)));
const { createDocumentRenderer } = await import(await moduleUrl(new URL('../docs/app/screens/documents.js', import.meta.url)));
const { createEntityScreens } = await import(await moduleUrl(new URL('../docs/app/screens/entities.js', import.meta.url)));
const { buildPersonPattern, buildPlacePattern } = await import(await moduleUrl(new URL('../docs/app/data/entities.js', import.meta.url)));
const { escapeHtml } = await import(await moduleUrl(new URL('../docs/app/rendering/html.js', import.meta.url)));
globalThis.window = { location: { hostname: 'example.github.io', pathname: '/Rosenberg/docs/' } };
const { documentNavigationUrl } = await import(await moduleUrl(new URL('../docs/app/rendering/navigation.js', import.meta.url)));
const options = { people: [{ id: 'eberhard', name: 'Eberhard' }], inlineMarkup: escapeHtml };

test('generic name pages include namesake effigies while ID pages distinguish them', async () => {
  const people = JSON.parse(await readFile(new URL('../data/people.json', import.meta.url), 'utf8'));
  const images = JSON.parse(await readFile(new URL('../data/images/images.json', import.meta.url), 'utf8'));
  const effigy = images.entries.find((entry) => entry.title === '[vogt_zu_Lauda]');
  const state = {};
  const { renderPersonPage } = createEntityScreens({
    state, getPeople: () => people,
    getDocuments: () => new Map([['data/images/images.json', { entries: [effigy] }]]),
    buildPersonPattern, escapeHtml, inlineMarkup: escapeHtml, markdownLinks: escapeHtml,
    dateSortValue: () => 0, formatDate: String,
    documentTitle: () => 'Images', documentNavigationUrl: () => '#',
    displayedLanguagesFor: () => [], imageMarkup: () => '',
  });
  for (const person of ['vogt_zu_Lauda']) {
    state.person = person;
    assert.ok(renderPersonPage().includes(effigy.coverImage), person);
  }
  state.person = 'Eberhard von Rosenberg';
  assert.ok(renderPersonPage().includes(effigy.coverImage));
  assert.doesNotMatch(renderPersonPage(), /Ambiguous name|Choose a person/);
  state.person = 'vogt_zu_Durn';
  assert.ok(!renderPersonPage().includes(effigy.coverImage));
});

test('ID pages select their images and seals; name routes include all namesakes', () => {
  const name = 'Eberhard von Rosenberg';
  const people = [{ id: 'lauda', name }, { id: 'durn', name }];
  const state = { person: 'lauda' };
  const entries = [
    { title: name, coverImage: 'generic-image' },
    { title: `${name} [durn]`, coverImage: 'other-image' },
    { title: '[lauda]', coverImage: 'direct-image' },
    { title: name, personId: 'lauda', coverImage: 'person-id-image' },
  ].map((entry) => ({ ...entry, type: 'link', url: 'https://example.com/collection' }));
  const seals = [name, `${name} [durn]`, '[lauda]'].map((person, index) => ({
    person, position: '0.5,0.5', size: 0.1, marker: `seal-${index}`,
  }));
  const { renderPersonPage } = createEntityScreens({
    state, getPeople: () => people,
    getDocuments: () => new Map([
      ['data/images/images.json', { entries }],
      ['data/documents/example.json', { entries: [{ img: { src: 'seal.jpg', seals } }] }],
    ]),
    buildPersonPattern, escapeHtml, inlineMarkup: escapeHtml, markdownLinks: escapeHtml,
    dateSortValue: () => 0, formatDate: String,
    documentTitle: () => 'Document', documentNavigationUrl: () => '#',
    displayedLanguagesFor: () => [], imageMarkup: (node, [seal]) => seal.marker,
  });
  const strictHtml = renderPersonPage();
  for (const marker of ['direct-image', 'person-id-image', 'seal-2']) assert.ok(strictHtml.includes(marker), marker);
  for (const marker of ['generic-image', 'other-image', 'seal-0', 'seal-1']) assert.ok(!strictHtml.includes(marker), marker);
  state.person = name;
  const nameHtml = renderPersonPage();
  assert.doesNotMatch(nameHtml, /Ambiguous name|Choose a person/);
  for (const marker of ['generic-image', 'other-image', 'direct-image', 'person-id-image', 'seal-0', 'seal-1', 'seal-2']) {
    assert.ok(nameHtml.includes(marker), marker);
  }
});

test('name routes aggregate source identities while person and evidence IDs select their views', () => {
  const name = 'Hans von Rosenberg';
  const people = [{ id: 'hans_1513', name }, { id: 'hans_1516', name }];
  const path = 'data/documents/hans.json';
  const entries = [
    { date: '1359', facts: [{ type: 'generic', person: name, content: 'appeared as a witness in 1359.' }] },
    { date: '1513', facts: [{ type: 'title', person: 'hans_1513', personTitle: ['Witness in 1513'] }] },
    { date: '1516', facts: [{ type: 'title', person: 'hans_1516', personTitle: ['Witness in 1516'] }] },
  ];
  const records = [0, 1].map((index) => ({
    name, _evidence: true, _treeKey: `@evidence/hans-${index}`,
    reconstruction: { name, key: `@evidence/hans-${index}`, status: 'source',
      mentions: [{ source: { path, pointer: `/entries/${index}/facts/0` }, field: 'person', date: entries[index].date }] },
  }));
  const state = { person: name, familyGraph: {
    valid: true, generated: true, records, reverse: new Map(), edges: [],
    view: 'facts', views: ['facts'], components: [],
    metadata: { schema: 4, coverage: { facts: {
      reconstructedPeople: 688, reconstructedRelationships: 476, conflicts: 0,
    } } },
  } };
  const { renderPersonPage } = createEntityScreens({
    state, getPeople: () => people, getDocuments: () => new Map([[path, { entries }]]),
    buildPersonPattern, escapeHtml, inlineMarkup: escapeHtml, markdownLinks: escapeHtml,
    dateSortValue: Number, formatDate: String, documentTitle: () => 'Document',
    documentNavigationUrl: (path, index) => `?document=${path}#entry-${index}`,
    displayedLanguagesFor: () => [],
  });
  const generic = renderPersonPage();
  for (const year of ['1513', '1516']) assert.ok(generic.includes(`Witness in ${year}`));
  assert.match(generic, /href="\?person=Hans%20von%20Rosenberg">Hans von Rosenberg<\/a> appeared as a witness in 1359/);
  assert.match(generic, /3 mentions/);
  assert.doesNotMatch(generic, /Choose a person|Ambiguous name|Source attestations|source identities|Reconstructed relationships|No resolved relationships/);

  state.person = 'hans_1513';
  const identified = renderPersonPage();
  assert.match(identified, /Witness in 1513/);
  assert.doesNotMatch(identified, /688 source identities|Reconstructed relationships/);
  assert.doesNotMatch(identified, /Witness in 1516|Source attestations/);

  state.person = '@evidence/hans-0';
  const evidence = renderPersonPage();
  assert.match(evidence, /<h3>Facts<\/h3>/);
  assert.doesNotMatch(evidence, /688 source identities|Reconstructed relationships/);
  assert.match(evidence, /href="\?person=Hans%20von%20Rosenberg">Hans von Rosenberg<\/a> appeared as a witness in 1359/);
  assert.doesNotMatch(evidence, /Witness in 1513|Witness in 1516/);

  // A name remains generic even if just one generated source identity is available.
  state.person = name;
  state.familyGraph.records = records.slice(0, 1);
  assert.match(renderPersonPage(), /3 mentions/);
  assert.doesNotMatch(renderPersonPage(), /Source attestations/);
});

test('person pages show matching guesses alongside facts, including guess-only sources', () => {
  const state = { person: 'Wyclo' };
  const documents = new Map([['data/books/example.json', { entries: [
    { date: '1341', english: 'Wyclo appears in this source fragment.', facts: [{ type: 'generic', person: 'Wyclo', content: 'appeared.' }], guesses: [{ type: 'spouse', person: 'Eberhard', of: 'Wyclo' }] },
    { date: '1342', guesses: [{ type: 'generic', person: 'Someone else', content: 'appeared.' }] },
  ] }]]);
  const screens = createEntityScreens({
    state, getPeople: () => [], getDocuments: () => documents,
    buildPersonPattern, escapeHtml, inlineMarkup: escapeHtml, markdownLinks: escapeHtml,
    dateSortValue: Number, formatDate: String, documentTitle: () => 'Book',
    documentNavigationUrl: (path, index) => `?document=${path}#entry-${index}`,
    displayedLanguagesFor: () => ['english'],
  });
  const html = screens.renderPersonPage();
  assert.match(html, /1 mention/);
  assert.match(html, /class="fact-text fact-guess"/);
  assert.equal((html.match(/class="facts facts-view"/g) || []).length, 1);
  assert.match(html, /Wyclo/);
  assert.match(html, /\?document=data\/books\/example.json#entry-0/);
  assert.match(html, /<h3>Facts<\/h3>/);
  assert.doesNotMatch(html, /Someone else|source fragment|Direct quotations/);
});

test('legacy facts and strings are excluded from fact views', () => {
  const legacy = { date: '1336', text: 'Arnold led the violence.' };
  const typed = { type: 'generic', person: 'Arnold', content: 'appeared.' };
  assert.equal(factText(legacy), '');
  assert.equal(factPersonMatch(legacy, 'Arnold'), '');
  assert.equal(renderFactsView([legacy, 'Legacy fact.'], options), '');
  const html = renderFactsView([legacy, typed], options);
  assert.doesNotMatch(html, /violence|1336|Legacy/);
  assert.match(html, /Arnold/);
});

test('shared facts view formats dates, groups repeated dates, and preserves person links', () => {
  const html = renderFactsView([
    { date: '1383', type: 'spouse', person: 'A', of: 'eberhard' },
    { date: '1383', type: 'generic', person: 'A', content: 'appeared.' },
    { date: '1421-03-02', type: 'generic', person: 'A', content: 'appeared later.' },
    { type: 'generic', person: 'A', content: 'appeared.' },
  ], options);
  assert.match(html, /class="facts facts-view"/);
  assert.equal((html.match(/datetime="1383"/g) || []).length, 1);
  assert.match(html, /class="fact-date" aria-hidden="true"/);
  assert.match(html, /1421, March 2/);
  assert.match(html, /href="\?person=eberhard"/);
  assert.match(html, /Undated/);
});

test('document facts use the shared view and respect the facts toggle', () => {
  const state = { showFacts: true };
  const { renderEntry } = createDocumentRenderer({ state, escapeHtml, ...options, getPeople: () => options.people });
  const facts = [{ date: '1383', type: 'spouse', person: 'A', of: 'eberhard' }];
  assert.equal(renderEntry({ facts }), `<article class="entry">${renderFactsView(facts, options)}</article>`);
  state.showFacts = false;
  assert.equal(renderEntry({ facts }), '');
});

test('document-level facts and mentions render once after the entries', () => {
  const { renderDocument } = createDocumentRenderer({
    state: { showFacts: true }, escapeHtml, formatDate: String, ...options,
    getPeople: () => options.people, documentTitle: () => 'Document', documentYear: () => '',
    entryAnchor: () => 'entry', markdownLinks: escapeHtml, languageMarkup: () => '',
    distinctFamilies: new Set(),
  });
  const doc = { date: '1383', entries: [{ title: 'First' }, { title: 'Second' }],
    facts: [{ type: 'generic', person: 'eberhard', content: 'appeared.' }],
    guesses: [{ type: 'generic', person: 'eberhard', content: 'may have appeared.' }],
    mention: [{ person: 'Elsewhere' }] };
  const html = renderDocument(doc, 'data/documents/example.json', 0);
  assert.equal((html.match(/class="facts facts-view"/g) || []).length, 1);
  assert.match(html, /may have appeared/);
  assert.match(html, /Elsewhere/);
  assert.match(html, /datetime="1383"/);
});

test('entity pages collect document-level facts only once for multiple matching entries', () => {
  const state = { person: 'eberhard' };
  const doc = { date: '1383', entries: [{ english: 'Eberhard' }, { english: 'Eberhard' }],
    facts: [{ type: 'generic', person: 'eberhard', content: 'appeared.' }] };
  const { renderPersonPage } = createEntityScreens({ state, getPeople: () => options.people,
    getDocuments: () => new Map([['data/documents/example.json', doc]]), buildPersonPattern,
    escapeHtml, inlineMarkup: escapeHtml, markdownLinks: escapeHtml, dateSortValue: Number,
    formatDate: String, documentTitle: () => 'Document', documentNavigationUrl: () => '#',
    displayedLanguagesFor: () => [] });
  assert.equal((renderPersonPage().match(/appeared\./g) || []).length, 1);
});

test('document facts and guesses share a chronological list', () => {
  const { renderEntry } = createDocumentRenderer({ state: { showFacts: true }, escapeHtml, ...options, getPeople: () => options.people });
  const html = renderEntry({ facts: [
    { type: 'generic', person: 'A', content: 'later.', date: '1400' },
    { type: 'generic', person: 'A', content: 'earlier.', date: '1380' },
  ], guesses: [{ type: 'generic', person: 'A', content: 'uncertain.', date: '1390' }] });
  assert.equal((html.match(/class="facts facts-view"/g) || []).length, 1);
  assert.ok(html.indexOf('earlier.') < html.indexOf('uncertain.'));
  assert.ok(html.indexOf('uncertain.') < html.indexOf('later.'));
  assert.match(html, /class="fact-text fact-guess"/);
});

test('shared facts view preserves the person screen ambiguity styling', () => {
  const html = renderFactsView([{ type: 'generic', person: 'Eberhard', content: 'appeared.' }], {
    ...options, itemClass: () => ' class="entity-fact-ambiguous"',
  });
  assert.match(html, /<li class="entity-fact-ambiguous">/);
});

test('document facts inherit the entry or document date while explicit fact dates take priority', () => {
  const { formatDate } = { formatDate: (date) => date };
  const { renderDocument } = createDocumentRenderer({
    state: { showFacts: true }, escapeHtml, formatDate, ...options,
    getPeople: () => options.people,
    documentTitle: () => 'Document', documentYear: () => '1383',
    entryAnchor: () => 'entry',
  });
  const doc = { date: '1383', entries: [
    { facts: [{ type: 'generic', person: 'A', content: 'appeared.' }, { type: 'generic', person: 'B', content: 'appeared.' }, { date: '1382', type: 'generic', person: 'A', content: 'appeared earlier.' }] },
    { date: '1384', facts: [{ type: 'generic', person: 'A', content: 'appeared.' }] },
  ] };
  const html = renderDocument(doc, 'data/documents/example.json', 0);
  assert.match(html, /datetime="1383"/);
  assert.match(html, /datetime="1382"/);
  assert.match(html, /datetime="1384"/);
  assert.doesNotMatch(html, /Undated/);
  assert.equal((html.match(/datetime="1383"/g) || []).length, 1);
  assert.equal(doc.entries[0].facts[0].person, 'A');
});

test('review label propositions merge nearby date ranges but keep distant periods separate', async () => {
  const target = 'data/documents/review.json';
  const mention = [{ person: 'Alice Smith' }];
  const documents = new Map([
    [target, { label: 'to review', mention }],
    ['data/documents/a.json', { date: '1200', label: 'Uissigheim', mention }],
    ['data/documents/b.json', { date: '1205-1220', label: 'Uissigheim', mention }],
    ['data/documents/c.json', { date: '1150-1180', label: 'Uissigheim', mention }],
    ['data/documents/d.json', { date: '1662', label: 'Uissigheim', mention }],
  ]);
  const { reviewNameLabelData } = createDocumentRenderer({ state: { documents } });
  const rows = await reviewNameLabelData(documents.get(target), target);
  // Only the year a date range starts in counts.
  assert.deepEqual(rows[0].labels.map(({ years }) => years), ['1150', '1200-1205', '1662']);
});

test('review label propositions suggest Kunz and Konrad in both directions with separate source links', async () => {
  const kunz = 'Kunz Arnold von Rosenberg';
  const konrad = 'Konrad Arnold von Rosenberg';
  const kunzPath = 'data/documents/kunz.json';
  const konradPath = 'data/documents/konrad.json';
  const kunzSource = 'data/documents/kunz-source.json';
  const konradSource = 'data/documents/konrad-source.json';
  const documents = new Map([
    [kunzPath, { date: '1450', label: 'to review', mention: [{ person: 'kunz-id' }] }],
    [konradPath, { date: '1450', label: 'to review', facts: [{ person: konrad }] }],
    [kunzSource, { date: '1450', label: 'Boxberg', entries: [{ mention: [{ person: kunz }] }] }],
    [konradSource, { date: '1450', label: 'Boxberg', guesses: [{ of: 'Conrad Arnold von Rosenberg' }] }],
    ['data/documents/distant.json', { date: '1501', label: 'Distant', mention: [{ person: konrad }] }],
    ['data/documents/other-family.json', { date: '1450', label: 'Other family', mention: [{ person: 'Konrad Arnold von Lauda' }] }],
  ]);
  const state = {
    documents, people: [{ id: 'kunz-id', name: kunz }],
    personNamesText: '# Men\nKunz\nKonrad, Conrad\nArnold',
  };
  const renderer = createDocumentRenderer({ state, escapeHtml });
  for (const [path, name, alternate, source] of [
    [kunzPath, kunz, konrad, konradSource],
    [konradPath, konrad, kunz, kunzSource],
  ]) {
    const doc = documents.get(path);
    const rows = await renderer.reviewNameLabelData(doc, path);
    assert.deepEqual(rows.map((row) => row.name), [name, alternate]);
    assert.deepEqual(rows.map((row) => row.labels.map(({ label, years }) => [label, years])),
      [[['Boxberg', '1450']], [['Boxberg', '1450']]]);
    const html = await renderer.reviewNameLabels(doc, path);
    assert.ok(html.includes(`data-proposition-name="${alternate}" data-proposition-label="Boxberg" data-proposition-years="1450"`));
    assert.deepEqual(await renderer.propositionDocuments(path, alternate, 'Boxberg', '1450'), [{ path: source }]);
  }
});

test('review label proposition chips use the title-free canonical person route', async () => {
  const [names, particles, titles, connectors, byNames] = await Promise.all([
    readFile(new URL('../data/names.md', import.meta.url), 'utf8'),
    readFile(new URL('../data/nobiliary_particles.md', import.meta.url), 'utf8'),
    Promise.all(['../data/titles-age.md', '../data/titles-office.md']
      .map((path) => readFile(new URL(path, import.meta.url), 'utf8'))).then((parts) => parts.join('\n')),
    readFile(new URL('../data/name-connectors.md', import.meta.url), 'utf8'),
    readFile(new URL('../data/by-names.md', import.meta.url), 'utf8'),
  ]);
  const places = [{ name: 'Seckendorf', variations: ['Seckendorf', 'Seckendorff'] }];
  const mention = [{ person: 'knight Hans von Seckendorf' }];
  const targetPath = 'data/documents/target.json';
  const documents = new Map([
    [targetPath, { date: '1514-10-01', label: 'to review', mention }],
    ['data/documents/other.json', { date: '1514', label: 'Uissigheim', mention }],
  ]);
  const state = {
    documents,
    personNamesText: names,
    nobiliaryParticlesText: particles,
    personNameTitlesText: titles,
    nameConnectorsText: connectors,
    byNamesText: byNames,
    places,
    canEditDocuments: false,
  };
  const { reviewNameLabels } = createDocumentRenderer({
    state, escapeHtml, inlineMarkup: escapeHtml, languageMarkup: () => '', formatDate: String,
    documentTitle: () => 'Document', documentYear: () => '', distinctFamilies: new Set(), getPeople: () => [], entryAnchor: () => '',
  });
  const html = await reviewNameLabels(documents.get(targetPath), targetPath);
  assert.match(html, /<span class="review-name">Hans von Seckendorf<\/span>/);
  assert.doesNotMatch(html, /<span class="review-name">knight Hans von Seckendorf/iu);
});

test('review label propositions do not parse a fact person reference as a second shorter name', async () => {
  const targetPath = 'data/documents/target.json';
  const otherPath = 'data/documents/other.json';
  const fact = { type: 'generic', person: 'Hans Konrad von Rosenberg', content: 'received a fief.' };
  const documents = new Map([
    [targetPath, { date: '1601-07-05', label: 'to review', entries: [{
      english: 'Adam Hector, Johann Konrad and Hans Dietrich von Rosenberg received houses.', facts: [fact],
    }] }],
    [otherPath, { date: '1602', label: 'Uissigheim', entries: [{
      english: 'Konrad von Rosenberg is named.', facts: [fact],
    }] }],
  ]);
  const state = {
    documents,
    personNameTitlesText: '',
    canEditDocuments: false,
  };
  const { reviewNameLabels } = createDocumentRenderer({
    state, escapeHtml, inlineMarkup: escapeHtml, languageMarkup: () => '', formatDate: String,
    documentTitle: () => 'Document', documentYear: () => '', distinctFamilies: new Set(), getPeople: () => [], entryAnchor: () => '',
  });
  const html = await reviewNameLabels(documents.get(targetPath), targetPath);
  assert.match(html, /<span class="review-name">Hans Konrad von Rosenberg<\/span>/);
  assert.doesNotMatch(html, /<span class="review-name">Konrad von Rosenberg<\/span>/);
});

test('review label propositions omit periods over 50 years away and retain the existing opacity rule', async () => {
  const documents = new Map([
    ['data/documents/review.json', { date: '1300', label: 'to review', mention: [{ person: 'Alice Smith' }] }],
    ['data/documents/full.json', { date: '1295', label: 'Full', mention: [{ person: 'Alice Smith' }] }],
    ['data/documents/near.json', { date: '1289', label: 'Nearby', mention: [{ person: 'Alice Smith' }] }],
    ['data/documents/cutoff.json', { date: '1250', label: 'Cutoff', mention: [{ person: 'Alice Smith' }] }],
    ['data/documents/far.json', { date: '1249', label: 'Far', mention: [{ person: 'Alice Smith' }] }],
  ]);
  const { reviewNameLabels } = createDocumentRenderer({
    state: { documents, canEditDocuments: false },
    escapeHtml, inlineMarkup: escapeHtml, languageMarkup: () => '', formatDate: (date) => date, documentTitle: () => 'Document', documentYear: () => '',
    distinctFamilies: new Set(), getPeople: () => [], entryAnchor: () => '',
  });
  const html = await reviewNameLabels(documents.get('data/documents/review.json'), 'data/documents/review.json');
  assert.match(html, /class="record-label proposition-button">Full \[1295\]/);
  assert.match(html, /class="record-label proposition-button is-outside-document-date">Nearby \[1289\]/);
  assert.match(html, /class="record-label proposition-button is-outside-document-date">Cutoff \[1250\]/);
  assert.doesNotMatch(html, /Far/);
});

test('review label propositions highlight only overlapping matching place-title ranges', async () => {
  const path = 'data/documents/target.json';
  const fact = (personTitle) => ({ person: 'Alice Smith', personTitle });
  const documents = new Map([
    [path, { date: '1300', entries: [{ facts: [fact(['Herr zu Boxberg'])] }] }],
    ['data/documents/a.json', { date: '1295', label: 'Match', entries: [{ facts: [fact(['zu Boxberg'])] }] }],
    ['data/documents/b.json', { date: '1305', label: 'Match', entries: [{ facts: [fact(['Ritter zu Boxberg'])] }] }],
    ['data/documents/c.json', { date: '1300', label: 'Wrong place', entries: [{ facts: [fact(['zu Lauda'])] }] }],
    ['data/documents/d.json', { date: '1300', label: 'No title', entries: [{ facts: [fact([])] }] }],
    ['data/documents/e.json', { date: '1299', label: 'Near', entries: [{ facts: [fact(['zu Boxberg'])] }] }],
  ]);
  window.setTimeout = setTimeout;
  const renderer = createDocumentRenderer({ state: { documents, people: [] }, escapeHtml });
  const html = await renderer.reviewNameLabels(documents.get(path), path);
  assert.match(html, /record-label proposition-button is-title-match">Match \[1295-1305\]/);
  assert.match(html, /record-label proposition-button">Wrong place \[1300\]/);
  assert.match(html, /record-label proposition-button">No title \[1300\]/);
  assert.match(html, /record-label proposition-button">Near \[1299\]/);

  documents.get(path).entries[0].facts[0].personTitle = [];
  const withoutTitles = createDocumentRenderer({ state: { documents, people: [] }, escapeHtml });
  assert.doesNotMatch(await withoutTitles.reviewNameLabels(documents.get(path), path), /is-title-match/);
});

test('label propositions exclude people known only by given name, including titled people', async () => {
  const [names, particles, titles, connectors, byNames] = await Promise.all([
    readFile(new URL('../data/names.md', import.meta.url), 'utf8'),
    readFile(new URL('../data/nobiliary_particles.md', import.meta.url), 'utf8'),
    readFile(new URL('../data/titles-office.md', import.meta.url), 'utf8'),
    readFile(new URL('../data/name-connectors.md', import.meta.url), 'utf8'),
    readFile(new URL('../data/by-names.md', import.meta.url), 'utf8'),
  ]);
  const path = 'data/documents/target.json';
  const mentions = ['König Rudolf', 'Bischof Heinrich', 'Rudolf', 'Heinrich von Rosenberg']
    .map((person) => ({ person }));
  const documents = new Map([
    [path, { date: '1300', mention: mentions }],
    ['data/documents/other.json', { date: '1300', label: 'Uissigheim', mention: mentions }],
  ]);
  window.setTimeout = setTimeout;
  const renderer = createDocumentRenderer({ state: {
    documents, personNamesText: names, nobiliaryParticlesText: particles,
    personNameTitlesText: titles, nameConnectorsText: connectors, byNamesText: byNames,
    places: [{ name: 'Rosenberg' }],
  }, escapeHtml });
  const html = await renderer.reviewNameLabels(documents.get(path), path);
  assert.match(html, /Heinrich von Rosenberg/);
  assert.doesNotMatch(html, /König Rudolf|Bischof Heinrich|>Rudolf</);
});

test('label ranges retain the source paths for each merged or undated interval', async () => {
  const target = 'data/documents/target.json';
  const mention = [{ person: 'Alice Smith' }];
  const documents = new Map([
    [target, { date: '1300', mention }],
    ['data/documents/a.json', { date: '1290', label: ['Uissigheim', 'Split'], mention }],
    ['data/documents/split.json', { date: '1295', label: 'Split', mention }],
    ['data/documents/b.json', { date: '1300', label: 'Uissigheim', mention }],
    ['data/documents/c.json', { date: '1320', label: 'Uissigheim', mention }],
    ['data/documents/d.json', { label: 'Uissigheim', mention }],
    ['data/documents/far.json', { date: '1400', label: 'Uissigheim', mention }],
  ]);
  const renderer = createDocumentRenderer({ state: { documents } });
  const rows = await renderer.reviewNameLabelData(documents.get(target), target);
  assert.ok(rows[0].labels.every(({ label }) => label !== 'Split'));
  const paths = async (years) => (await renderer.propositionDocuments(target, 'Alice Smith', 'Uissigheim', years)).map(({ path }) => path);
  assert.deepEqual(await paths('1290-1300'), ['data/documents/a.json', 'data/documents/b.json']);
  assert.deepEqual(await paths('1320'), ['data/documents/c.json']);
  assert.deepEqual(await paths(''), ['data/documents/d.json']);
  assert.ok(!rows[0].labels.some(({ years }) => years === '1400'));
});

test('label ranges use only the beginning of document date ranges', async () => {
  const target = 'data/documents/target.json';
  const mention = [{ person: 'Alice Smith' }];
  const documents = new Map([
    [target, { date: '1300-01-01/1400-12-31', mention }],
    ['data/documents/a.json', { date: '1290-1390', label: 'Uissigheim', mention }],
    ['data/documents/b.json', { date: '1300-02--1350-03', label: 'Uissigheim', mention }],
    ['data/documents/far.json', { date: '1400/1450', label: 'Uissigheim', mention }],
  ]);
  const renderer = createDocumentRenderer({ state: { documents } });
  const rows = await renderer.reviewNameLabelData(documents.get(target), target);
  assert.deepEqual(rows[0].labels.map(({ years }) => years), ['1290-1300']);
  assert.deepEqual((await renderer.propositionDocuments(target, 'Alice Smith', 'Uissigheim', '1290-1300')).map(({ path }) => path), ['data/documents/a.json', 'data/documents/b.json']);
});

test('only documents to review offer mention label propositions', () => {
  const { renderDocument } = createDocumentRenderer({
    state: {}, escapeHtml, inlineMarkup: escapeHtml, languageMarkup: () => '', formatDate: (date) => date,
    documentTitle: () => 'Document', documentYear: () => '', distinctFamilies: new Set(), getPeople: () => [], entryAnchor: () => '',
  });
  const render = (label) => renderDocument({ label, entries: [] }, 'data/documents/target.json', 0);
  assert.match(render('to review'), /data-review-name-labels=/);
  assert.doesNotMatch(render('Czechia'), /data-review-name-labels=/);
});

test('a book publication date is not used as a fact date', () => {
  const { renderDocument } = createDocumentRenderer({
    state: { showFacts: true }, escapeHtml, formatDate: (date) => date, ...options,
    getPeople: () => options.people,
    documentTitle: () => 'Book', documentYear: () => '1872',
    markdownLinks: escapeHtml, entryAnchor: () => 'entry',
  });
  const html = renderDocument({ date: '1872', entries: [{ facts: [{ type: 'generic', person: 'A', content: 'appeared.' }] }] }, 'data/books/example.json', 0);
  assert.match(html, /Undated/);
  assert.doesNotMatch(html, /datetime="1872"/);
});

const { factText, factPersonMatch, sourceFactDate } = await import(await moduleUrl(new URL('../docs/app/rendering/facts.js', import.meta.url)));

test('typed relationship facts render all supported relations with ID links and title lists', () => {
  const people = [{ id: 'arnold', name: 'Arnold von Rosenberg' }, { id: 'eberhard', name: 'Eberhard von Rosenberg' }];
  for (const [type, phrase] of [['parent', 'is parent of'], ['sibling', 'is sibling of'], ['spouse', 'is spouse of'], ['kin', 'is kin of']]) {
    const fact = { type, person: 'arnold', personTitle: ['der Ältere', 'Ritter'], of: 'eberhard', ofTitle: ['der Jüngere'], ...(type === 'kin' ? { term: 'Vetter' } : {}) };
    const html = renderFactsView([fact], { ...options, people });
    assert.match(html, /href="\?person=arnold">Arnold von Rosenberg<\/a>, der Ältere, Ritter/);
    assert.match(html, /href="\?person=eberhard">Eberhard von Rosenberg<\/a>, der Jüngere/);
    assert.ok(html.includes(phrase));
    assert.equal(factText(fact, people), `Arnold von Rosenberg, der Ältere, Ritter ${phrase} Eberhard von Rosenberg, der Jüngere${type === 'kin' ? ' (Vetter)' : ''}.`);
  }
});

test('typed title facts generate readable assertions and unknown names link to name routes', () => {
  const fact = { type: 'title', person: 'Unknown von Rosenberg', personTitle: ['der Jüngere', 'Ritter'] };
  const html = renderFactsView([fact], options);
  assert.match(html, /href="\?person=Unknown%20von%20Rosenberg">Unknown von Rosenberg<\/a> is designated der Jüngere, Ritter\./);
  assert.equal(factText(fact), 'Unknown von Rosenberg is designated der Jüngere, Ritter.');
  const noTitles = renderFactsView([{ type: 'spouse', person: 'A', of: 'B' }], options);
  assert.doesNotMatch(noTitles, /undefined|null|<\/a>,/);
});

test('typed names, title lists, and kinship terms are escaped without interpreting markup', () => {
  const html = renderFactsView([{ type: 'kin', person: '<img src=x>', personTitle: ['<script>'], of: 'B & C', term: '<b>Vetter</b>' }], options);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /B &amp; C/);
  assert.match(html, /&lt;b&gt;Vetter&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<img|<script|<b>/);
});

test('explicit null dates suppress inherited dates and date grouping restarts correctly', () => {
  const fact = { type: 'title', person: 'A', personTitle: ['Ritter'] };
  const html = renderFactsView([fact, { ...fact, date: null }, fact], { ...options, defaultDate: '1395' });
  assert.equal((html.match(/datetime="1395"/g) || []).length, 2);
  assert.equal((html.match(/>Undated</g) || []).length, 1);
  assert.equal(sourceFactDate({ date: null }, { date: '1395' }, {}, 'data/documents/a.json'), '');
  for (const path of ['data/books/a.json', 'data/notes/a.json']) {
    assert.equal(sourceFactDate(fact, { date: '1872' }, { date: '1871' }, path), '');
    assert.equal(sourceFactDate({ ...fact, date: '1395' }, { date: '1872' }, {}, path), '1395');
  }
});

test('typed participant matching preserves exact ID identity and ambiguous name discovery', () => {
  const people = [{ id: 'lauda', name: 'Eberhard' }, { id: 'durn', name: 'Eberhard' }];
  assert.equal(factPersonMatch({ type: 'spouse', person: 'X', of: 'lauda' }, 'lauda', people), 'direct');
  assert.equal(factPersonMatch({ type: 'title', person: 'durn' }, 'lauda', people), '');
  assert.equal(factPersonMatch({ type: 'title', person: 'Eberhard' }, 'lauda', people), 'ambiguous');
  assert.equal(factPersonMatch({ type: 'title', person: 'LAUDA' }, 'lauda', people), '');
  assert.equal(factPersonMatch({ type: 'title', person: 'durn' }, 'Eberhard', people), 'direct');
});

function typedPersonScreen(state, people, documents) {
  return createEntityScreens({
    state, getPeople: () => people, getDocuments: () => new Map(documents),
    buildPersonPattern, escapeHtml, inlineMarkup: escapeHtml, markdownLinks: escapeHtml,
    dateSortValue: (date) => Number.parseInt(date, 10) || 0, formatDate: String,
    documentTitle: () => 'Source document', documentNavigationUrl: (path, index) => `?record=${path}&entry=${index}`,
    displayedLanguagesFor: () => [], imageMarkup: () => '',
  }).renderPersonPage();
}

test('person pages include typed facts on either side and retain source links without merging homonyms', () => {
  const people = [{ id: 'lauda', name: 'Eberhard' }, { id: 'durn', name: 'Eberhard' }];
  const documents = [['data/documents/a.json', { date: '1395', entries: [{ source: 'Charter A', facts: [
    { type: 'spouse', person: 'Else', of: 'lauda', personTitle: ['direct marker'] },
    { type: 'title', person: 'Eberhard', personTitle: ['unresolved marker'] },
    { type: 'title', person: 'durn', personTitle: ['other identity marker'] },
  ] }] }]];
  const html = typedPersonScreen({ person: 'lauda' }, people, documents);
  assert.match(html, /direct marker/);
  assert.match(html, /unresolved marker/);
  assert.doesNotMatch(html, /other identity marker/);
  assert.match(html, /class="entity-fact-ambiguous"/);
  assert.match(html, /href="\?record=data\/documents\/a.json&amp;entry=0"/);
  assert.doesNotMatch(html, /Charter A/);
  assert.match(html, /datetime="1395"/);
});

test('aggregated person facts never inherit book or note dates and retain explicit event dates', () => {
  const people = [{ id: 'arnold', name: 'Arnold' }];
  const documents = ['books', 'notes'].map((kind) => [`data/${kind}/a.json`, { date: '1872', entries: [{ date: '1871', facts: [
    { type: 'title', person: 'arnold', personTitle: ['Undated designation'] },
    { type: 'title', person: 'arnold', personTitle: ['Dated designation'], date: '1395' },
    { type: 'title', person: 'arnold', personTitle: ['Unknown date designation'], date: null },
  ] }] }]);
  const html = typedPersonScreen({ person: 'arnold' }, people, documents);
  assert.match(html, /Undated designation/);
  assert.match(html, /datetime="1395"/);
  assert.doesNotMatch(html, /datetime="187[12]"/);
  assert.match(html, />Undated</);
});

test('unregistered typed names have working generic person pages', () => {
  const html = typedPersonScreen({ person: 'Unknown Arnold' }, [], [['data/documents/a.json', { date: '1395', entries: [{ facts: [
    { type: 'title', person: 'Unknown Arnold', personTitle: ['Ritter'] },
  ] }] }]]);
  assert.match(html, /<h2>Unknown Arnold<\/h2>/);
  assert.match(html, /is designated Ritter/);
  assert.doesNotMatch(html, /Person not found/);
});


test('source links are optional, preserve inline links, and address source entries', () => {
  const facts = [{ date: '1400', type: 'generic', person: 'eberhard', content: 'held Boxberg.' }];
  assert.doesNotMatch(renderFactsView(facts, options), /fact-source-link|data-fact-source/);
  for (const path of ['data/books/example.json', 'data/documents/example.json', 'data/images/images.json']) {
    const url = documentNavigationUrl(path, 2);
    const html = renderFactsView(facts, { ...options, sourceHref: () => url });
    assert.match(html, /<li data-fact-source>/);
    assert.ok(html.includes(`class="fact-source-link" href="${escapeHtml(url)}"`));
    assert.match(html, /aria-label="Open fact source"/);
    assert.match(html, /href="\?person=eberhard"/);
    assert.doesNotMatch(html, /<a[^>]*><a/, 'source and person links are separate anchors');
    assert.doesNotMatch(html, />data\//, 'no visible source URLs added');
  }
});

test('person and place fact rows link to the correct source entry after sorting', () => {
  const people = options.people;
  const documents = new Map([
    ['data/books/example.json', { book: 'Example', entries: [{ facts: [{ date: '1400', type: 'generic', person: 'eberhard', content: 'held Boxberg.' }] }] }],
    ['data/documents/example.json', { date: '1380', entries: [{}, { facts: [{ type: 'generic', person: 'eberhard', content: 'visited Boxberg.' }] }] }],
    ['data/images/images.json', { entries: [{ facts: [{ date: '1390', type: 'generic', person: 'eberhard', content: 'is depicted at Boxberg.' }] }] }],
  ]);
  const state = { person: 'eberhard' };
  const screens = createEntityScreens({
    state, getPeople: () => people, getPlaces: () => [{ id: 'boxberg', name: 'Boxberg', variations: ['Boxberg'] }],
    getDocuments: () => documents, buildPersonPattern, buildPlacePattern, escapeHtml,
    inlineMarkup: escapeHtml, markdownLinks: escapeHtml, documentNavigationUrl,
    dateSortValue: (date) => Number.parseInt(date, 10) || 0, formatDate: String,
    documentTitle: () => 'Source', displayedLanguagesFor: () => [], imageMarkup: () => '',
  });
  for (const kind of ['person', 'place']) {
    if (kind === 'place') { state.person = ''; state.place = 'boxberg'; }
    const html = kind === 'person' ? screens.renderPersonPage() : screens.renderPlacePage();
    const facts = html.match(/<section class="entity-facts"[^>]*>(.*?)<\/section>/)[1];
    const links = [...facts.matchAll(/class="fact-source-link" href="([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(links, [
      documentNavigationUrl('data/documents/example.json', 1),
      documentNavigationUrl('data/images/images.json', 0),
      documentNavigationUrl('data/books/example.json', 0),
    ].map(escapeHtml), kind);
  }
});


test('generic facts render linked subjects, titles, deceased status and escaped bodies', () => {
  const people = [{ id: 'arnold', name: 'Arnold von Rosenberg' }];
  const fact = { type: 'generic', person: 'arnold', personTitle: ['Ritter', 'zu Boxberg'], personDeceased: true, content: 'held property at Boxberg <script>.' };
  assert.equal(factText(fact, people), 'Arnold von Rosenberg, Ritter, zu Boxberg (deceased) held property at Boxberg <script>.');
  const html = renderFactsView([fact], { ...options, people });
  assert.match(html, /href="\?person=arnold">Arnold von Rosenberg<\/a>, Ritter, zu Boxberg \(deceased\) held property at Boxberg &lt;script&gt;\./);
  assert.equal(factPersonMatch(fact, 'arnold', people), 'direct');
  assert.equal(factPersonMatch(fact, 'Arnold von Rosenberg', people), 'direct');
  assert.equal(factText({ type: 'generic', person: 'Unknown', content: 'witnessed the agreement.' }), 'Unknown witnessed the agreement.');
});

test('non-person subjects render as escaped text without person links', () => {
  const fact = { type: 'generic', subject: 'Boxberg <Castle>', content: 'was attacked <script>.' };
  assert.equal(factText(fact), 'Boxberg <Castle> was attacked <script>.');
  const html = renderFactsView([fact], options);
  assert.match(html, /Boxberg &lt;Castle&gt; was attacked &lt;script&gt;\./);
  assert.doesNotMatch(html, /person-link|\?person=/);
  assert.equal(factPersonMatch(fact, fact.subject), '');
});

test('mentions render as people and places lines including people already in facts', () => {
  const markup = renderFactsView([{ type: 'generic', person: 'Eberhard', content: 'sells.' }], {
    people: [], inlineMarkup: escapeHtml,
    mention: [{ person: 'Eberhard' }, { person: 'Konrad von Uissigheim', personTitle: ['knight'] }, { place: 'boxberg' }],
    places: [{ id: 'boxberg', name: 'Boxberg' }],
  });
  assert.match(markup, /Mentions also people:.*Konrad von Uissigheim<\/a>, knight/);
  assert.match(markup, /Mentions also people:[^<]*<a[^>]*>Eberhard/);
  assert.match(markup, /Mentions also places:.*href="\?place=Boxberg"/);
});

test('estate facts render and appear on the exact place page by ID', () => {
  const places = [{ id: 'castle', name: 'Castle' }, { id: 'village', name: 'Village' }];
  const people = [{ id: 'arnold', name: 'Arnold' }];
  const estate = { type: 'estate', person: 'arnold', placeIds: ['castle'], estateType: 'acquired', description: 'Received as a fief.' };
  const documents = new Map([['data/documents/estate.json', { date: '1400', facts: [estate], entries: [{}] }]]);
  const state = { place: 'castle' };
  const screens = createEntityScreens({ state, getPeople: () => people, getPlaces: () => places,
    getDocuments: () => documents, buildPersonPattern, buildPlacePattern, escapeHtml,
    inlineMarkup: escapeHtml, markdownLinks: escapeHtml, documentNavigationUrl,
    dateSortValue: (date) => Number.parseInt(date, 10) || 0, formatDate: String,
    documentTitle: () => 'Source', displayedLanguagesFor: () => [], imageMarkup: () => '' });
  const html = screens.renderPlacePage();
  assert.match(html, /acquired property at <a class="place-link" href="\?place=castle">Castle<\/a>\. Received as a fief\./);
  assert.match(html, /fact-source-link/);
  state.place = 'village';
  assert.doesNotMatch(screens.renderPlacePage(), /Received as a fief/);
  const family = renderFactsView([{ type: 'estate', subject: 'The Rosenberg family', placeIds: ['castle'], estateType: 'sold' }], { ...options, places });
  assert.match(family, /The Rosenberg family disposed of property at/);
});

test('place pages show every matching image and facts and guesses without source excerpts', () => {
  const places = [{ id: 'boxberg', name: 'Boxberg', variations: ['Boxberg'] }];
  const documents = new Map([
    ['data/images/images.json', { entries: [
      { title: 'Matching effigy', label: 'effigy', placeId: 'boxberg', date: '1600', url: 'effigy.png' },
      { title: 'Matching illustration', placeId: 'boxberg', date: '1400', url: 'illustration.png' },
      { title: 'Undated image', placeId: 'boxberg', url: 'undated.png' },
      { title: 'Other illustration', placeId: 'elsewhere', url: 'other.png' },
    ] }],
    ['data/books/example.json', { entries: [{ english: 'Boxberg source fragment', guesses: [
      { type: 'generic', subject: 'The family', content: 'possibly held Boxberg.', date: '1400' },
    ] }] }],
    ['data/documents/example.json', { date: '1390', facts: [
      { type: 'generic', subject: 'The family', content: 'held Boxberg.' },
    ], entries: [{ english: 'Boxberg document fragment' }] }],
  ]);
  const screens = createEntityScreens({ state: { place: 'boxberg' }, getPeople: () => [], getPlaces: () => places,
    getDocuments: () => documents, buildPersonPattern, buildPlacePattern, escapeHtml,
    inlineMarkup: escapeHtml, markdownLinks: escapeHtml, documentNavigationUrl,
    dateSortValue: (date) => Number.parseInt(date, 10) || Infinity, formatDate: String,
    documentTitle: () => 'Source', displayedLanguagesFor: () => ['english'], imageMarkup: () => '' });
  const html = screens.renderPlacePage();
  assert.match(html, /Matching effigy/);
  assert.match(html, /Matching illustration/);
  assert.ok(html.indexOf('Matching illustration') < html.indexOf('Matching effigy'));
  assert.ok(html.indexOf('Matching effigy') < html.indexOf('Undated image'));
  assert.doesNotMatch(html, /Other illustration/);
  assert.match(html, /held Boxberg/);
  assert.match(html, /possibly held Boxberg/);
  assert.doesNotMatch(html, /source fragment|document fragment|place-mention/);
});

test('settlement pages include dependent place facts and images without duplicates', () => {
  const places = [
    { id: 'town', name: 'Town', variations: ['Town'] },
    { id: 'castle', parent: 'town', name: 'Fortress', variations: ['Fortress'] },
    { id: 'other', name: 'Elsewhere', variations: ['Elsewhere'] },
  ];
  const documents = new Map([
    ['data/images/images.json', { entries: [
      { title: 'Castle image', placeId: 'castle', url: 'castle.png' },
      { title: 'Town image', placeId: 'town', url: 'town.png' },
      { title: 'Other image', placeId: 'other', url: 'other.png' },
    ] }],
    ['data/documents/example.json', { facts: [
      { type: 'estate', subject: 'The family', placeIds: ['castle'], estateType: 'acquired', description: 'Castle estate.' },
      { type: 'generic', subject: 'The family', content: 'held Fortress.' },
      { type: 'generic', subject: 'The family', content: 'held Town.' },
    ], entries: [{}] }],
  ]);
  const state = { place: 'town' };
  const screens = createEntityScreens({ state, getPeople: () => [], getPlaces: () => places,
    getDocuments: () => documents, buildPersonPattern, buildPlacePattern, escapeHtml,
    inlineMarkup: escapeHtml, markdownLinks: escapeHtml, documentNavigationUrl,
    dateSortValue: () => 0, formatDate: String, documentTitle: () => 'Source',
    displayedLanguagesFor: () => [], imageMarkup: () => '' });
  const html = screens.renderPlacePage();
  assert.match(html, /Castle image/);
  assert.match(html, /Town image/);
  assert.doesNotMatch(html, /Other image/);
  assert.equal((html.match(/Castle estate\./g) || []).length, 1);
  assert.match(html, /held Fortress/);
  assert.match(html, /held Town/);
  state.place = 'castle';
  const castleHtml = screens.renderPlacePage();
  assert.match(castleHtml, /Castle image/);
  assert.doesNotMatch(castleHtml, /Town image|held Town/);
});
