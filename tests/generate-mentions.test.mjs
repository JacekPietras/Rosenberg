import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { recognizeMentions, regenerate, resolveMentionPerson } from '../scripts/linters/generate_mentions.mjs';

test('a mention worker keeps processing its batch after a file disappears', { timeout: 15_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'generate-mentions-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const remaining = join(directory, 'remaining.json');
  await writeFile(remaining, '{"mention":[{"place":"stale"}]}');

  const worker = fork(new URL('../scripts/linters/generate_mentions.mjs', import.meta.url), ['--check'], {
    env: { ...process.env, MENTION_WORKER: '1' },
  });
  t.after(() => {
    if (worker.exitCode === null && worker.signalCode === null) worker.kill();
  });
  let result;
  worker.on('message', (message) => {
    if (message.ready) {
      worker.send({ files: [join(directory, 'missing.json'), remaining] });
    } else {
      result = message.result;
      worker.send({ done: true });
    }
  });
  assert.deepEqual(await once(worker, 'exit'), [0, null]);
  assert.deepEqual(result, { mentions: 0, files: 1, stale: 1, changed: [remaining] });
});

test('recognizes Commander Wolfgang von Rosenberg before and', () => {
  assert.deepEqual(recognizeMentions('Commander Wolfgang von Rosenberg and'), [
    { person: 'Wolfgang von Rosenberg' },
  ]);
  const found = recognizeMentions('[with a list of the weapons and grain stores inventoried by Commander Wolfgang von Rosenberg and Fritz von Soll, cellarer at Gelchsheim]');
  assert.ok(found.some(({ person }) => person === 'Wolfgang von Rosenberg'), JSON.stringify(found));
  const titled = recognizeMentions('[inventoried by Hauskomtur Wolfgang von Rosenberg and Fritz von Soll]');
  assert.ok(titled.some(({ person, personTitle }) => person === 'Wolfgang von Rosenberg'
    && personTitle?.includes('Hauskomtur')), JSON.stringify(titled));
});

test('recognizes historical s forms in people and places', () => {
  for (const spelling of ['Roßenberg', 'Roſenberg']) {
    const mentions = recognizeMentions(`of a meeting of the guardians Georg Sigmund von ${spelling}, Martin Conrad von Eyb,`);
    assert.ok(mentions.some((item) => item.person === 'Georg Siegmund von Rosenberg'), JSON.stringify(mentions));
  }
});

test('generated mentions normalize uncertain given-name annotations', () => {
  assert.deepEqual(recognizeMentions('Hans [Dietrich?] Christoph von Rosenberg'), [
    { person: 'Hans Dietrich Christoph von Rosenberg' },
  ]);
  assert.deepEqual(recognizeMentions('Hans (Johan?) Christoph von Rosenberg'), [
    { person: 'Hans Christoph von Rosenberg' },
  ]);
});

test('unqualified Clingenberg and compound Burg surnames do not create false identities', () => {
  const mentions = recognizeMentions('Heintz von Clingenberg, Berthold von Burg-Grumbach and Albrecht von Burg-Lon.');
  assert.ok(!mentions.some(({ person, place }) =>
    person === 'Heinrich von Klingenberg bei Wipfeld' || place === 'schloss-klingenberg-wipfeld'
    || person === 'Berthold von Burg' || person === 'Albrecht von Burg'));
  assert.deepEqual(recognizeMentions('Hans Jakob von Berlichingen, Amtmann zu Burg-Ebrach'), [
    { person: 'Hans Jakob von Berlichingen', personTitle: ['Amtmann zu Burg-Ebrach'] },
  ]);
});

test('shared place designations are attached to both brothers, not separate place mentions', () => {
  const mentions = recognizeMentions('the brothers Albrecht Christoph and Georg Siegmund von Rosenberg zu Waldmannshofen zu Haltenbergstetten zu Gnötzheim zu Schüpf;');
  const titles = ['zu Gnötzheim', 'zu Haltenbergstetten', 'zu Schüpf', 'zu Waldmannshofen'];
  for (const person of ['Albrecht Christoph von Rosenberg', 'Georg Siegmund von Rosenberg']) {
    assert.deepEqual(mentions.find((item) => item.person === person)?.personTitle, titles);
  }
  assert.equal(mentions.some((item) => item.place), false);
});

test('document mentions combine entry text and exclude people stated anywhere in its facts', () => {
  const document = { place: 'Boxberg', entries: [
    { english: 'Arnold von Rosenberg and Kunz von Rosenberg witnessed this.', mention: [{ place: 'stale' }] },
    { english: 'Arnold von Rosenberg appeared again.' },
  ], facts: [{ type: 'generic', person: 'Kunz von Rosenberg', content: 'witnessed this.' }] };
  regenerate(document, '/project/data/documents/example.json', { mentions: 0 });
  assert.equal(document.entries.some((entry) => 'mention' in entry), false);
  assert.equal(document.mention.filter((item) => item.person === 'Arnold von Rosenberg').length, 1);
  assert.equal(document.mention.some((item) => item.person === 'Kunz von Rosenberg'), false);
  assert.equal(document.mention.some((item) => item.place === 'boxberg-town'), true);
});

test('resolves a shared title only when it identifies one registry person', () => {
  const item = { person: 'Konrad von Rosenberg', personTitle: ['Vizedom zu Amberg'] };
  const people = [{ id: 'konrad', name: item.person, title: ['Vizedom zu Amberg'] },
    { id: 'other', name: item.person }];
  assert.equal(resolveMentionPerson(item, people).person, 'konrad');
  assert.deepEqual(resolveMentionPerson({ person: item.person }, people), { person: item.person });
  assert.deepEqual(resolveMentionPerson(item, [...people, { ...people[0], id: 'another' }]), item);
  assert.deepEqual(resolveMentionPerson({ ...item, personTitle: ['Ritter'] }, people), { ...item, personTitle: ['Ritter'] });
});

test('a locative office title subsumes its bare title in generated mentions', () => {
  assert.deepEqual(recognizeMentions('for Bishop Hans zu Würzburg was'), [
    { person: 'Bischof Hans', personTitle: ['Bischof zu Würzburg'] },
  ]);
});

test('keeps an age title and a residence title as separate generated titles', () => {
  assert.deepEqual(recognizeMentions('Arnold von Rosenberg der Jüngere of Boxberg'), [
    { person: 'Arnold von Rosenberg', personTitle: ['der Jüngere', 'zu Boxberg'] },
  ]);
});

test('keeps a locative landgrave designation out of the person name', () => {
  assert.deepEqual(recognizeMentions('On June 8, 1489, Hans Landgraf zu Leuchtenberg enfeoffed Michael'), [
    { person: 'Hans', personTitle: ['Landgraf zu Leuchtenberg'] },
  ]);
  assert.deepEqual(recognizeMentions('was enfeoffed by Hans, Landgraf zu Leuchtenberg with the farm'), [
    { person: 'Hans', personTitle: ['Landgraf zu Leuchtenberg'] },
  ]);
});

test('same-named people with different designations stay separate mentions', () => {
  const found = recognizeMentions('Kunz von Rosenberg zu Reichelsburg, Kunz von Rosenberg zu Bartenstein');
  assert.equal(found.length, 2);
  assert.equal(found.every((item) => item.person === 'Kunz von Rosenberg' && item.personTitle.length === 1), true);
});

test('a bishop and an abbot of the same name are not merged', () => {
  const found = recognizeMentions('Johann, Bishop of Würzburg, and Johann, Abbot of Fulda');
  assert.equal(found.length, 2);
  assert.equal(found.every((item) => item.personTitle.length === 1), true);
});

test('keeps the count and canon of Wertheim separate across document text and facts', () => {
  const document = { entries: [
    { english: 'Rudolf von Wertheim, Graf and Rudolf von Wertheim, Canon zu Würzburg, brothers, renounce their rights.' },
    { english: 'Graf Rudolf von Wertheim confirmed the renunciation.' },
  ], facts: [{ type: 'generic', subject: 'the properties', content: 'were released by Rudolf von Wertheim.' }] };
  regenerate(document, '/project/data/documents/example.json', { mentions: 0 });
  assert.deepEqual(document.mention.filter((item) => item.person === 'Rudolf von Wertheim'), [
    { person: 'Rudolf von Wertheim', personTitle: ['Domherr zu Würzburg'] },
    { person: 'Rudolf von Wertheim', personTitle: ['Graf von Wertheim'] },
  ]);
});

test('a fuller Arnold von Rosenberg mention covers shorter forms and keeps Domherr separate', () => {
  const attestations = [
    'Arnold von Rosenberg',
    'Arnold von Rosenberg, Ritter',
    'Arnold von Rosenberg, Vogt zu Lauda',
    'Arnold von Rosenberg, Ritter, Vogt zu Lauda',
    'Arnold von Rosenberg, Domherr',
  ];
  const text = `${attestations.join('. ')}.`;
  const person = 'Arnold von Rosenberg';

  assert.deepEqual(recognizeMentions(text), [
    { person, personTitle: ['Domherr'] },
    { person, personTitle: ['Ritter', 'Vogt zu Lauda'] },
  ]);
});

test('removes fact-backed occurrences before merging same-name titles', () => {
  const stated = new Map([['Eberhard von Rosenberg', [['Vogt zu Dürn'], ['genannt von Zimmern'], ['der Jüngere']]]]);
  assert.deepEqual(recognizeMentions(
    'Lord Eberhard von Rosenberg, Vogt of Dürn, Eberhard von Rosenberg, called von Zimmern',
    { stated },
  ), []);
});
