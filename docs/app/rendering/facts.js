import { escapeHtml } from './html.js';
import { personMentionClass } from '../data/person-name-recognition.js?v=29';

const RELATIONS = { parent: 'is parent of', sibling: 'is sibling of', spouse: 'is spouse of' };
const hasDate = (value) => value && typeof value === 'object' && Object.hasOwn(value, 'date');

export function isTypedFact(fact) {
  return !!fact && typeof fact === 'object' && Object.hasOwn(fact, 'type');
}

export function factDate(fact, defaultDate = '') {
  return (hasDate(fact) ? fact.date : defaultDate) ?? '';
}

export function sourceFactDate(fact, doc, entry, path = '') {
  const isBookOrNote = /^data\/(?:books|notes)\//.test(path) || !!doc?.book;
  return factDate(fact, isBookOrNote ? '' : hasDate(entry) ? entry.date : doc?.date);
}

function personName(value, people) {
  return people.find((person) => person.id && person.id === value)?.name || String(value || '');
}

function titles(value) {
  return Array.isArray(value) ? value.filter((title) => typeof title === 'string' && title.trim()).join(', ') : '';
}

function typedText(fact, participant, literal, place) {
  if (fact.type === 'estate') {
    const subject = Object.hasOwn(fact, 'subject') ? literal(fact.subject) : participant(fact.person, fact.personTitle);
    const action = { acquired: 'acquired', sold: 'disposed of', kept: 'held' }[fact.estateType] || 'held';
    const locations = (fact.placeIds || []).map(place).join(', ');
    const description = fact.description ? ` ${literal(fact.description)}` : '';
    return `${subject}${fact.personDeceased === true ? ' (deceased)' : ''} ${action} property at ${locations}.${description}`;
  }
  if (fact.type === 'generic' && Object.hasOwn(fact, 'subject')) return `${literal(fact.subject)} ${literal(fact.content || '')}`;
  if (fact.type === 'title') return `${participant(fact.person)} is designated ${literal(titles(fact.personTitle))}.`;
  if (fact.type === 'death') {
    const when = fact.diedOn ? `died on ${literal(fact.diedOn)}` : `died before ${literal(fact.diedBefore || '')}`;
    const circumstances = typeof fact.circumstances === 'string' && fact.circumstances.trim()
      ? ` (${literal(fact.circumstances)})` : '';
    return `${participant(fact.person, fact.personTitle)} ${when}${circumstances}.`;
  }
  const person = participant(fact.person, fact.personTitle);
  if (fact.type === 'generic') return `${person}${fact.personDeceased === true ? ' (deceased)' : ''} ${literal(fact.content || '')}`;
  const other = participant(fact.of, fact.ofTitle);
  if (fact.type === 'kin') return `${person} is kin of ${other} (${literal(fact.term || '')}).`;
  return RELATIONS[fact.type] ? `${person} ${RELATIONS[fact.type]} ${other}.` : '';
}

export function factText(fact, people = [], places = []) {
  if (!isTypedFact(fact)) return '';
  return typedText(fact, (value, designations) => {
    const title = titles(designations);
    return `${personName(value, people)}${title ? `, ${title}` : ''}`;
  }, String, (id) => places.find((place) => place.id === id)?.name || String(id));
}

// Returns an exact ID match, a name-only discovery match, or no match.
export function factPersonMatch(fact, query, people = []) {
  const selected = people.find((person) => person.id && person.id === query);
  const name = selected?.name || String(query || '');
  if (!name) return '';
  const sameName = (value) => String(value).toLocaleLowerCase() === name.toLocaleLowerCase();
  if (isTypedFact(fact)) {
    let nameMatch = false;
    for (const value of [fact.person, fact.of]) {
      if (typeof value !== 'string') continue;
      const identified = people.find((person) => person.id && person.id === value);
      if (selected) {
        if (identified?.id === selected.id) return 'direct';
        if (!identified && sameName(value)) nameMatch = true;
      } else if (sameName(identified?.name || value)) return 'direct';
    }
    return nameMatch ? 'ambiguous' : '';
  }
  return '';
}

// Explicit IDs stay specific; plain names use the generic name route.
export function renderFactText(fact, { people = [], places = [], personNames = [], inlineMarkup }) {
  const peopleById = new Map(people.filter((person) => person.id).map((person) => [person.id, person]));
  if (isTypedFact(fact)) {
    return typedText(fact, (value, designations) => {
      const person = peopleById.get(value);
      const name = person?.name || String(value || '');
      const title = titles(designations);
      const mentionClass = person?.id ? 'person-id-link' : personMentionClass(name);
      return `<a class="person-link ${mentionClass}" href="?person=${encodeURIComponent(person?.id || name)}">${escapeHtml(name)}</a>${title ? `, ${escapeHtml(title)}` : ''}`;
    }, (value) => inlineMarkup ? inlineMarkup(String(value ?? '')) : escapeHtml(value), (id) => {
      const name = places.find((place) => place.id === id)?.name || id;
      return `<a class="place-link" href="?place=${encodeURIComponent(id)}">${escapeHtml(name)}</a>`;
    });
  }
  return '';
}
