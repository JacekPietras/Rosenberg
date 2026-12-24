import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { moduleUrl } from './browser-module.mjs';

const { parsePlaces, findPlaceByName, buildPlacePattern, buildPersonPattern, buildSourcePersonPattern } = await import(await moduleUrl(new URL('../docs/app/data/entities.js', import.meta.url)));
const { buildDocumentPersonPatterns, findPersonNameMentions, personMentionClass } = await import(await moduleUrl(new URL('../docs/app/data/person-name-recognition.js', import.meta.url)));
const { createMarkupRenderer } = await import(await moduleUrl(new URL('../docs/app/rendering/markup.js', import.meta.url)));

test('place matching accepts historical s forms and resolves the stored name', () => {
  const places = [{ id: 'test', name: 'Rosenberg', variations: ['Rosenberg', 'Wasserburg'] }];
  for (const spelling of ['Roßenberg', 'Roſenberg', 'Waßerburg', 'Waſſerburg']) {
    assert.equal(spelling.match(buildPlacePattern(places))?.[0], spelling);
    assert.equal(findPlaceByName(places, spelling)?.id, 'test');
  }
});

test('source names take precedence over places and explicit IDs remain specific', async () => {
  const [names, particles, placesJson, byNames] = await Promise.all(['names.md', 'nobiliary_particles.md', 'places.json', 'by-names.md']
    .map((file) => readFile(new URL(`../data/${file}`, import.meta.url), 'utf8')));
  const places = parsePlaces(placesJson);
  const people = [{ id: 'hans_id', name: 'Hans von Rosenberg' }, { id: 'irmtraut', name: 'Irmtraut' }];
  const state = { people, places, personPattern: buildPersonPattern(people),
    byNamesText: byNames, personNamesText: names, nobiliaryParticlesText: particles,
    sourcePersonPattern: buildSourcePersonPattern(names, particles, places, '', '', byNames), placePattern: buildPlacePattern(places) };
  const { inlineMarkup } = createMarkupRenderer({ state });
  const person = (name) => `<a class="person-link ${personMentionClass(name)}" href="?person=${encodeURIComponent(name)}">${name}</a>`;
  assert.equal(inlineMarkup('Margaretha von Rosenberg'), person('Margaretha von Rosenberg'));
  assert.equal(inlineMarkup('Hans Mönch von Rosenberg'), person('Hans Mönch von Rosenberg'));
  assert.equal(inlineMarkup('Margaretha v. Rosenberg'),
    `<a class="person-link ${personMentionClass('Margaretha v. Rosenberg')}" href="?person=${encodeURIComponent('Margaretha von Rosenberg')}">Margaretha v. Rosenberg</a>`);
  assert.equal(inlineMarkup('[hans_id]'), '<a class="person-link person-id-link" href="?person=hans_id">Hans von Rosenberg</a>');
  // Irmtraut is a spelling of Irmtrud in data/names.md, so the link leads there.
  assert.equal(inlineMarkup('Irmtraut'),
    `<a class="person-link ${personMentionClass('Irmtraut')}" href="?person=Irmtrud">Irmtraut</a>`);
  assert.match(inlineMarkup('Rosenberg'), /^<a class="place-link"/);
  assert.doesNotMatch(inlineMarkup('Unknown von Rosenberg'), /class="person-link"/);
});

test('coordinated by-name mentions link each brother to the inherited place route', async () => {
  const files = ['names.md', 'nobiliary_particles.md', 'places.json', 'by-names.md', 'name-connectors.md', 'titles-age.md', 'titles-office.md'];
  const [names, particles, placesJson, byNames, connectors, ageTitles, officeTitles] = await Promise.all(files
    .map((file) => readFile(new URL(`../data/${file}`, import.meta.url), 'utf8')));
  const places = parsePlaces(placesJson);
  const titles = `${ageTitles}\n${officeTitles}`;
  const people = [];
  const state = { people, places, personPattern: [], personNamesText: names, byNamesText: byNames,
    nobiliaryParticlesText: particles, nameConnectorsText: connectors, personNameTitlesText: titles,
    sourcePersonPattern: buildSourcePersonPattern(names, particles, places, titles, connectors, byNames),
    placePattern: buildPlacePattern(places) };
  const { inlineMarkup } = createMarkupRenderer({ state });
  const rendered = inlineMarkup('Hainrich Marschalk von Pappenheim, also acting for his brothers Goerg and Chuonrat Marschalken, acknowledges that he sold the Pappenheim convent');
  assert.match(rendered, /href="\?person=Heinrich%20Marschalk%20von%20Pappenheim"/u);
  assert.match(rendered, /href="\?person=Georg%20Marschalk%20von%20Pappenheim"/u);
  assert.match(rendered, /href="\?person=Konrad%20Marschalk%20von%20Pappenheim"/u);
});

test('coordinated links keep uncertain given-name annotations in their labels', () => {
  const personNamesText = '# Men\nHans\nDietrich\nChristoph\nGeorg';
  const nobiliaryParticlesText = 'von';
  const places = [{ name: 'Rosenberg' }];
  const state = { personNamesText, nobiliaryParticlesText, places, byNamesText: 'Schenk' };
  const { inlineMarkup } = createMarkupRenderer({ state });
  const source = 'Hans [Dietrich?] and Georg (Johan?) Christoph von Rosenberg';
  const rendered = inlineMarkup(source);
  assert.equal(rendered.replace(/<[^>]+>/gu, ''), source);
  assert.match(rendered, /person=Hans%20Dietrich%20von%20Rosenberg">Hans \[Dietrich\?\]<\/a>/u);
  assert.match(rendered, /person=Georg%20Christoph%20von%20Rosenberg">Georg \(Johan\?\) Christoph von Rosenberg<\/a>/u);
});

test('includes Brigitta’s birth surname in the clickable text of the widowed sisters passage', () => {
  const places = [{ name: 'Seckendorf' }, { name: 'Rosenberg' }];
  const state = {
    personNamesText: '# Women\nKatharina\nBrigitta',
    nobiliaryParticlesText: 'von',
    nameConnectorsText: '// birth-name markers\nnée',
    byNamesText: 'Schenk',
    places,
    placePattern: buildPlacePattern(places),
  };
  const { inlineMarkup } = createMarkupRenderer({ state });
  const source = 'for the widowed sisters Katharina and Brigitta von Seckendorf, née von Rosenberg, with properties and rights';
  const rendered = inlineMarkup(source);
  assert.match(rendered, /href="\?person=Brigitta%20von%20Rosenberg">Brigitta von Seckendorf, née von Rosenberg<\/a>, with properties and rights$/u);
  assert.equal(rendered.replace(/<[^>]+>/gu, ''), source);

  const settings = ['', state.nameConnectorsText, state.nobiliaryParticlesText, state.personNamesText, state.byNamesText, places];
  const patterns = buildDocumentPersonPatterns([source], ...settings);
  const mentions = findPersonNameMentions(source, ...settings, patterns.source, [], patterns.coordinated);
  state.documentPersonNameLookup = () => mentions;
  assert.equal(inlineMarkup(source), rendered);
});

test('does not repeat a coordinated by-name before its trailing residence title', async () => {
  const files = ['names.md', 'nobiliary_particles.md', 'places.json', 'by-names.md', 'name-connectors.md', 'titles-age.md', 'titles-office.md'];
  const [names, particles, placesJson, byNames, connectors, ageTitles, officeTitles] = await Promise.all(files
    .map((file) => readFile(new URL(`../data/${file}`, import.meta.url), 'utf8')));
  const places = parsePlaces(placesJson);
  const titles = `${ageTitles}\n${officeTitles}`;
  const state = { people: [], places, personPattern: [], personNamesText: names, byNamesText: byNames,
    nobiliaryParticlesText: particles, nameConnectorsText: connectors, personNameTitlesText: titles,
    sourcePersonPattern: buildSourcePersonPattern(names, particles, places, titles, connectors, byNames),
    placePattern: buildPlacePattern(places) };
  const { inlineMarkup } = createMarkupRenderer({ state });
  const source = 'Brothers Hans and Lutz Mönch von Rosenberg zu Hainstadt, sell to';
  const rendered = inlineMarkup(source);
  assert.equal(rendered.replace(/<[^>]+>/gu, ''), source);
  assert.match(rendered, /href="\?person=Hans%20M%C3%B6nch%20von%20Rosenberg"/u);
  assert.ok(rendered.includes(`<a class="person-link person-mention-blue" href="?person=${encodeURIComponent('Ludwig Mönch von Rosenberg')}">Lutz Mönch von Rosenberg zu Hainstadt</a>`));
});

test('inline links keep the three compound names from the fief list intact', async () => {
  const files = ['names.md', 'nobiliary_particles.md', 'places.json', 'by-names.md', 'name-connectors.md', 'titles-age.md', 'titles-office.md'];
  const [names, particles, placesJson, byNames, connectors, ageTitles, officeTitles] = await Promise.all(files
    .map((file) => readFile(new URL(`../data/${file}`, import.meta.url), 'utf8')));
  const places = parsePlaces(placesJson);
  const titles = `${ageTitles}\n${officeTitles}`;
  const state = { people: [], places, personPattern: [], personNamesText: names, byNamesText: byNames,
    nobiliaryParticlesText: particles, nameConnectorsText: connectors, personNameTitlesText: titles,
    sourcePersonPattern: buildSourcePersonPattern(names, particles, places, titles, connectors, byNames),
    placePattern: buildPlacePattern(places) };
  const { inlineMarkup } = createMarkupRenderer({ state });
  const rendered = inlineMarkup('enfeoffs Adam Hector, Johann Konrad and Hans Dietrich von Rosenberg with houses');
  for (const route of [
    'Adam Hector von Rosenberg',
    'Hans Konrad von Rosenberg',
    'Hans Dietrich von Rosenberg',
  ]) assert.ok(rendered.includes(`href="?person=${encodeURIComponent(route)}"`), route);
  assert.doesNotMatch(rendered, /href="\?person=Konrad%20von%20Rosenberg"/u);
});

test('links all three names in a coordinated Marschalk list', async () => {
  const files = ['names.md', 'nobiliary_particles.md', 'places.json', 'by-names.md', 'name-connectors.md', 'titles-age.md', 'titles-office.md'];
  const [names, particles, placesJson, byNames, connectors, ageTitles, officeTitles] = await Promise.all(files
    .map((file) => readFile(new URL(`../data/${file}`, import.meta.url), 'utf8')));
  const places = parsePlaces(placesJson);
  const titles = `${ageTitles}\n${officeTitles}`;
  const state = { people: [], places, personPattern: [], personNamesText: names, byNamesText: byNames,
    nobiliaryParticlesText: particles, nameConnectorsText: connectors, personNameTitlesText: titles,
    sourcePersonPattern: buildSourcePersonPattern(names, particles, places, titles, connectors, byNames),
    placePattern: buildPlacePattern(places) };
  const { inlineMarkup } = createMarkupRenderer({ state });
  const text = 'Chuoncz Rosenkrancz declares that he has reached an amicable settlement with Sigmund, Haubt, and Hainrich Marschalken zu Pappenheim and all the Marschalk von Pappenheim concerning';
  const rendered = inlineMarkup(text);
  for (const route of ['Siegmund Marschalk', 'Haubt Marschalk', 'Heinrich Marschalk']) {
    assert.ok(rendered.includes(`href="?person=${encodeURIComponent(route)}"`), route);
  }
});

test('highlights the complete final name in a list ending with von Rosenberg', async () => {
  const files = ['names.md', 'nobiliary_particles.md', 'places.json', 'by-names.md', 'name-connectors.md', 'titles-age.md', 'titles-office.md'];
  const [names, particles, placesJson, byNames, connectors, ageTitles, officeTitles] = await Promise.all(files
    .map((file) => readFile(new URL(`../data/${file}`, import.meta.url), 'utf8')));
  const places = parsePlaces(placesJson);
  const titles = `${ageTitles}\n${officeTitles}`;
  const state = { people: [], places, personPattern: [], personNamesText: names, byNamesText: byNames,
    nobiliaryParticlesText: particles, nameConnectorsText: connectors, personNameTitlesText: titles,
    sourcePersonPattern: buildSourcePersonPattern(names, particles, places, titles, connectors, byNames),
    placePattern: buildPlacePattern(places) };
  const { inlineMarkup } = createMarkupRenderer({ state });
  const text = 'Among those named: Thomas, Anselm, Eberhard, Ulrich, and Georg von Rosenberg.';
  const rendered = inlineMarkup(text);
  assert.ok(rendered.includes(`<a class="person-link person-mention-blue" href="?person=${encodeURIComponent('Georg von Rosenberg')}">Georg von Rosenberg</a>`));
  for (const name of ['Thomas', 'Anselm', 'Eberhard', 'Ulrich']) {
    assert.ok(rendered.includes(`href="?person=${encodeURIComponent(`${name} von Rosenberg`)}"`), name);
  }
});

test('links only the given names before brothers von Rosenberg', async () => {
  const files = ['names.md', 'nobiliary_particles.md', 'places.json', 'by-names.md', 'name-connectors.md', 'titles-age.md', 'titles-office.md'];
  const [names, particles, placesJson, byNames, connectors, ageTitles, officeTitles] = await Promise.all(files
    .map((file) => readFile(new URL(`../data/${file}`, import.meta.url), 'utf8')));
  const places = parsePlaces(placesJson);
  const titles = `${ageTitles}\n${officeTitles}`;
  const state = { people: [], places, personPattern: [], personNamesText: names, byNamesText: byNames,
    nobiliaryParticlesText: particles, nameConnectorsText: connectors, personNameTitlesText: titles,
    sourcePersonPattern: buildSourcePersonPattern(names, particles, places, titles, connectors, byNames),
    placePattern: buildPlacePattern(places) };
  const { inlineMarkup } = createMarkupRenderer({ state });
  const rendered = inlineMarkup('confirms to the nobles Peter, Johann, and Ulrich, brothers von Rosenberg, their mutual inheritance');
  for (const [givenName, route] of [['Peter', 'Peter von Rosenberg'], ['Johann', 'Hans von Rosenberg'], ['Ulrich', 'Ulrich von Rosenberg']]) {
    assert.ok(rendered.includes(`href="?person=${encodeURIComponent(route)}">${givenName}</a>`), givenName);
  }
  assert.match(rendered, /, brothers von Rosenberg, their mutual inheritance/u);
  assert.doesNotMatch(rendered, /href="\?person=[^"]*Rosenberg[^"]*">[^<]*von Rosenberg/u);
});

test('keeps the shared Edelknecht title outside brother links and routes', async () => {
  const files = ['names.md', 'nobiliary_particles.md', 'places.json', 'by-names.md', 'name-connectors.md', 'titles-age.md', 'titles-office.md'];
  const [names, particles, placesJson, byNames, connectors, ageTitles, officeTitles] = await Promise.all(files
    .map((file) => readFile(new URL(`../data/${file}`, import.meta.url), 'utf8')));
  const places = parsePlaces(placesJson);
  const titles = `${ageTitles}\n${officeTitles}`;
  const state = { people: [], places, personPattern: [], personNamesText: names, byNamesText: byNames,
    nobiliaryParticlesText: particles, nameConnectorsText: connectors, personNameTitlesText: titles,
    sourcePersonPattern: buildSourcePersonPattern(names, particles, places, titles, connectors, byNames),
    placePattern: buildPlacePattern(places) };
  const { inlineMarkup } = createMarkupRenderer({ state });
  const rendered = inlineMarkup('Bernger and Heinrich, brothers von Eubigheim, Edelknecht, sell their forest');
  assert.ok(rendered.includes(`href="?person=${encodeURIComponent('Bernger von Eubigheim')}">Bernger</a>`));
  assert.ok(rendered.includes(`href="?person=${encodeURIComponent('Heinrich von Eubigheim')}">Heinrich</a>`));
  assert.match(rendered, /, brothers von Eubigheim, Edelknecht, sell their forest/u);
  assert.doesNotMatch(rendered, /href="\?person=[^"]*(?:Edelknecht|Eubigheim)[^"]*">[^<]*(?:Edelknecht|Eubigheim)/u);
});

test('highlights Georg von Rosenberg after an adjacent witness list', async () => {
  const files = ['names.md', 'nobiliary_particles.md', 'places.json', 'by-names.md', 'name-connectors.md', 'titles-age.md', 'titles-office.md'];
  const [names, particles, placesJson, byNames, connectors, ageTitles, officeTitles] = await Promise.all(files
    .map((file) => readFile(new URL(`../data/${file}`, import.meta.url), 'utf8')));
  const places = parsePlaces(placesJson);
  const titles = `${ageTitles}\n${officeTitles}`;
  const state = { people: [], places, personPattern: [], personNamesText: names, byNamesText: byNames,
    nobiliaryParticlesText: particles, nameConnectorsText: connectors, personNameTitlesText: titles,
    sourcePersonPattern: buildSourcePersonPattern(names, particles, places, titles, connectors, byNames),
    placePattern: buildPlacePattern(places) };
  const { inlineMarkup } = createMarkupRenderer({ state });
  const text = 'pledged to Ulrich and Heinrich von Rechberg, Thomas, Ulrich, and Georg von Rosenberg,';
  const rendered = inlineMarkup(text);
  assert.ok(rendered.includes(`href="?person=${encodeURIComponent('Georg von Rosenberg')}"`));
  assert.ok(rendered.includes(`href="?person=${encodeURIComponent('Thomas von Rosenberg')}"`));
  assert.ok(rendered.includes(`href="?person=${encodeURIComponent('Ulrich von Rosenberg')}"`));
});

test('routes a trailing zum place as a title rather than part of the name', async () => {
  const files = ['names.md', 'nobiliary_particles.md', 'places.json', 'by-names.md', 'name-connectors.md', 'titles-age.md', 'titles-office.md'];
  const [names, particles, placesJson, byNames, connectors, ageTitles, officeTitles] = await Promise.all(files
    .map((file) => readFile(new URL(`../data/${file}`, import.meta.url), 'utf8')));
  const places = parsePlaces(placesJson);
  const titles = `${ageTitles}\n${officeTitles}`;
  const state = { people: [], places, personPattern: [], personNamesText: names, byNamesText: byNames,
    nobiliaryParticlesText: particles, nameConnectorsText: connectors, personNameTitlesText: titles,
    sourcePersonPattern: buildSourcePersonPattern(names, particles, places, titles, connectors, byNames),
    placePattern: buildPlacePattern(places) };
  const { inlineMarkup } = createMarkupRenderer({ state });
  const rendered = inlineMarkup('transferred the said Amt Klingenberg to Konrad von Rosenberg zum Bartenstein and his cousin');
  assert.ok(rendered.includes(`href="?person=${encodeURIComponent('Konrad von Rosenberg')}"`));
  assert.ok(rendered.includes('Konrad von Rosenberg zum Bartenstein'));
});
