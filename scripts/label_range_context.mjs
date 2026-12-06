import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parsePeople, parsePlaces } from '../docs/app/data/entities.js';

// Keep the CLI and the review list on the same document collection and data.
export async function loadLabelRangeContext(root) {
  const read = (path) => readFile(join(root, path), 'utf8');
  const [places, people, names, particles, ageTitles, officeTitles, connectors, seats, byNames, files] = await Promise.all([
    read('data/places.json'), read('data/people.json'), read('data/names.md'),
    read('data/nobiliary_particles.md'), read('data/titles-age.md'), read('data/titles-office.md'),
    read('data/name-connectors.md'), read('data/title-seats.md'), read('data/by-names.md'),
    readdir(join(root, 'data/documents'), { withFileTypes: true }),
  ]);
  const filenames = files.filter((entry) => entry.isFile() && entry.name.endsWith('.json')).map((entry) => entry.name).sort();
  const documents = new Map();
  for (let i = 0; i < filenames.length; i += 100) {
    const entries = await Promise.all(filenames.slice(i, i + 100).map(async (name) => {
      const path = `data/documents/${name}`;
      return [path, JSON.parse(await read(path))];
    }));
    for (const entry of entries) documents.set(...entry);
  }
  return { documents, state: {
    documents, places: parsePlaces(places), people: parsePeople(people), personNamesText: names,
    nobiliaryParticlesText: particles, personNameTitlesText: `${ageTitles}\n${officeTitles}`,
    nameConnectorsText: `${connectors}\n${seats}`, byNamesText: byNames,
  } };
}
