import { personHasFamilyName, personRouteName, personRouteNameWithAlternateGivenNames } from '../data/person-name-recognition.js?v=33';
import { factDate } from '../rendering/facts.js?v=11';
import { dateSortValue } from '../rendering/dates.js';
import { renderFactsView } from '../components/facts_view.js?v=13';
import { confidencePercentage } from './document-confidence.js';

const propositionGivenNameAlternates = new Map([
  ['kunz', 'Konrad'],
  ['konrad', 'Kunz'],
]);

export function createDocumentRenderer({
  state,
  formatDate,
  escapeHtml,
  markdownLinks,
  inlineMarkup,
  urlMarkup,
  languageMarkup,
  treeMarkup,
  imageMarkup,
  diagramMarkup,
  entryAnchor,
  entryHasSource,
  documentTitle,
  documentYear,
  getPeople,
  distinctFamilies,
}) {
  let indexedPlaces;
  let placeKeys = new Map();
  const mentionKey = (name) => state.searchNameKey ? state.searchNameKey(name) : name.toLocaleLowerCase();

  function personMentions(doc) {
    const found = new Map();
    const peopleById = new Map((state.people || []).filter((person) => person.id).map((person) => [person.id, person.name]));
    if (indexedPlaces !== state.places) {
      indexedPlaces = state.places;
      placeKeys = new Map();
      for (const place of state.places || []) {
        const forms = [place.name, ...(place.variations || [])].filter(Boolean);
        for (const form of forms) placeKeys.set(String(form).trim().toLocaleLowerCase(), String(place.id || place.name).toLocaleLowerCase());
      }
    }
    const add = (routeName, titles = []) => {
      if (!state.searchIncludeGivenNames && !personHasFamilyName(routeName, state.personNameTitlesText, state.nameConnectorsText, state.nobiliaryParticlesText, state.personNamesText, state.byNamesText, state.places)) return;
      const key = mentionKey(routeName);
      if (!key) return;
      if (!found.has(key)) found.set(key, { name: routeName, places: new Set() });
      for (const title of Array.isArray(titles) ? titles : []) {
        const place = String(title).match(/(?:^|\s)zu\s+(.+)$/iu)?.[1]?.trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
        if (place) found.get(key).places.add(placeKeys.get(place) || place);
      }
    };
    const addReference = (reference, titles) => {
      if (typeof reference !== 'string') return;
      const name = peopleById.get(reference) || reference;
      add(personRouteName(name, state.personNameTitlesText, state.nameConnectorsText, state.nobiliaryParticlesText, state.personNamesText, state.byNamesText, state.places), titles);
    };
    for (const entry of [doc, ...(doc.entries || [])]) {
      for (const item of [...(entry.facts || []), ...(entry.guesses || [])]) {
        addReference(item?.person, item?.personTitle);
        addReference(item?.of, item?.ofTitle);
      }
      for (const item of entry.mention || []) {
        addReference(item?.person, item?.personTitle);
      }
    }
    return found;
  }

  let indexedDocuments;
  let mentionsByPath;
  let documentsByMention;
  let indexPromise;
  function documentMentionIndex() {
    if (indexPromise) return indexPromise;
    if (indexedDocuments === state.documents && mentionsByPath && documentsByMention) return Promise.resolve(mentionsByPath);
    indexedDocuments = state.documents;
    mentionsByPath = new Map();
    documentsByMention = new Map();
    const paths = [...(state.documents || [])].filter(([path]) => path.startsWith('data/documents/'));
    let cursor = 0;
    indexPromise = new Promise((resolve) => {
      const schedule = globalThis.requestIdleCallback || ((callback) => globalThis.setTimeout(() => callback({ timeRemaining: () => 8 }), 0));
      const process = (deadline) => {
        let processed = 0;
        while (cursor < paths.length && (processed < 12 || deadline.timeRemaining() > 2)) {
          const [path, doc] = paths[cursor++];
          const mentions = personMentions(doc);
          mentionsByPath.set(path, mentions);
          for (const [key, mention] of mentions) {
            if (!documentsByMention.has(key)) documentsByMention.set(key, []);
            documentsByMention.get(key).push({ path, doc, mention });
          }
          processed++;
        }
        if (cursor < paths.length) schedule(process);
        else resolve(mentionsByPath);
      };
      schedule(process);
    }).finally(() => { indexPromise = null; });
    return indexPromise;
  }

  function labelsForMentionedDocument(doc) {
    if (doc?.deleted) return ['deleted'];
    const values = Array.isArray(doc?.label) ? doc.label : [doc?.label];
    const labels = [...new Set(values.map((label) => String(label || '').trim())
      .filter((label) => label && !/^proposed:/i.test(label) && !['to review', 'important', 'split'].includes(label.toLocaleLowerCase())))];
    return labels.length ? labels : values.some((label) => String(label || '').trim()) ? (state.searchIncludeUnclassified ? ['Unclassified'] : []) : ['Uissigheim'];
  }

  function documentYearBounds(date) {
    const value = String(date || '');
    const start = value.split(/\/|--/)[0].replace(/^(\d{4})-\d{4}$/, '$1');
    const year = start.match(/^(\d{4})(?:-\d{2}(?:-\d{2})?)?$/)?.[1];
    return year ? [Number(year), Number(year)] : null;
  }

  async function reviewNameLabelData(doc, path) {
    const index = await documentMentionIndex();
    const mentions = index.get(path) || personMentions(doc);
    const people = new Map(mentions);
    // Keep source documents and date ranges separate for each suggested name.
    for (const { name, places } of mentions.values()) {
      const alternate = personRouteNameWithAlternateGivenNames(name, propositionGivenNameAlternates,
        state.personNameTitlesText, state.nameConnectorsText, state.nobiliaryParticlesText, state.personNamesText, state.byNamesText, state.places);
      if (!alternate) continue;
      const key = mentionKey(alternate);
      if (!people.has(key) && documentsByMention.has(key)) people.set(key, { name: alternate, places });
    }
    const documentYears = documentYearBounds(doc.date);
    if (!people.size) return [];
    const labelsByName = new Map([...people.keys()].map((key) => [key, new Map()]));
    for (const key of people.keys()) {
      for (const { path: otherPath, doc: otherDoc, mention } of documentsByMention.get(key) || []) {
        if (otherPath === path) continue;
        const years = documentYearBounds(otherDoc.date);
        for (const label of labelsForMentionedDocument(otherDoc)) {
          const range = labelsByName.get(key).get(label) || { intervals: [], titleIntervals: new Map(), hasUndated: false };
          if (!years) range.hasUndated = true;
          if (years) {
            range.intervals.push(years);
            for (const place of people.get(key).places) {
              if (!mention.places.has(place)) continue;
              if (!range.titleIntervals.has(place)) range.titleIntervals.set(place, []);
              range.titleIntervals.get(place).push(years);
            }
          }
          labelsByName.get(key).set(label, range);
        }
      }
    }
    const mergeIntervals = (values) => values.sort((left, right) => left[0] - right[0] || left[1] - right[1])
      .reduce((merged, interval) => {
        const previous = merged.at(-1);
        if (previous && interval[0] - previous[1] <= 10) previous[1] = Math.max(previous[1], interval[1]);
        else merged.push([...interval]);
        return merged;
      }, []);
    const rows = [...people].map(([key, { name }]) => {
      const labels = [...labelsByName.get(key)]
        .flatMap(([label, range]) => {
          const intervals = mergeIntervals(range.intervals);
          const titleIntervals = [...range.titleIntervals.values()].flatMap(mergeIntervals);
          const visibleIntervals = intervals.filter(([start, end]) => {
            if (!documentYears) return true;
            const distance = end < documentYears[0]
              ? documentYears[0] - end
              : start > documentYears[1] ? start - documentYears[1] : 0;
            return distance <= 50;
          });
          const chips = visibleIntervals.map(([start, end]) => {
            const distance = !documentYears ? 0 : end < documentYears[0]
              ? documentYears[0] - end
              : start > documentYears[1] ? start - documentYears[1] : 0;
            const titleMatch = !!documentYears && distance === 0 && titleIntervals.some(([titleStart, titleEnd]) =>
              titleStart <= end && titleEnd >= start && titleStart <= documentYears[1] && titleEnd >= documentYears[0]);
            return { label, years: start === end ? `${start}` : `${start}-${end}`, outsideDate: distance > 10, titleMatch };
          });
          if (range.hasUndated) chips.push({ label, years: '', outsideDate: false });
          return chips;
        })
        .sort((left, right) => left.label.localeCompare(right.label, undefined, { sensitivity: 'base' })
          || left.years.localeCompare(right.years, undefined, { numeric: true }));
      return labels.length ? { name, labels } : null;
    }).filter(Boolean);
    return rows;
  }

  async function reviewNameLabels(doc, path) {
    const rows = (await reviewNameLabelData(doc, path)).map(({ name, labels }) => `<div class="review-name-label-row"><span class="review-name">${escapeHtml(name)}</span><div class="review-name-labels">${labels.map(({ label, years, outsideDate, titleMatch }) => {
        return `<button type="button" data-proposition-name="${escapeHtml(name)}" data-proposition-label="${escapeHtml(label)}" data-proposition-years="${escapeHtml(years)}" aria-expanded="false" class="record-label proposition-button${outsideDate ? ' is-outside-document-date' : ''}${titleMatch ? ' is-title-match' : ''}">${escapeHtml(label)}${years ? ` [${years}]` : ''}</button>`;
      }).join('')}</div></div>`);
    return rows.length ? `<div class="review-name-mentions" data-proposition-path="${escapeHtml(path)}" tabindex="-1" aria-label="Labels in other documents where names are mentioned">${rows.join('')}</div>` : '';
  }

  async function propositionDocuments(path, name, label, years) {
    await documentMentionIndex();
    const key = mentionKey(name);
    const bounds = years ? years.split('-').map(Number) : null;
    if (bounds?.length === 1) bounds.push(bounds[0]);
    return (documentsByMention.get(key) || []).filter(({ path: otherPath, doc }) => {
      if (otherPath === path || !labelsForMentionedDocument(doc).includes(label)) return false;
      const date = documentYearBounds(doc.date);
      return bounds ? date && date[0] <= bounds[1] && date[1] >= bounds[0] : !date;
    }).map(({ path: otherPath }) => ({ path: otherPath }));
  }

  function renderEntry(entry, { title = true, subheading = true, date = true, source = true, image = true, deferredDetails = false, path = '', index = null, documentDate = '' } = {}) {
    const entryDate = date && entry.date ? `<p class="entry-date">${escapeHtml(formatDate(entry.date))}</p>` : '';
    const anchor = path && index !== null ? ` id="${entryAnchor(path, index)}"` : '';
    const defaultDate = /^data\/(?:books|notes)\//.test(path) ? '' : Object.hasOwn(entry, 'date') ? entry.date : documentDate;
    const items = state.showFacts && !deferredDetails ? [...(entry.facts || []), ...(entry.guesses || []).map((fact) => ({ ...fact, isGuess: true }))]
      .sort((a, b) => dateSortValue(factDate(a, defaultDate)) - dateSortValue(factDate(b, defaultDate))) : [];
    const facts = state.showFacts && !deferredDetails ? renderFactsView(items, {
      people: getPeople(),
      personNames: state.familyGraph?.valid ? state.familyGraph.records.map((person) => person.name) : [],
      inlineMarkup,
      defaultDate,
      mention: entry.mention,
      places: state.places,
    }) : '';
    const listRenderer = treeMarkup;
    const editableText = state.active === 'documents' && state.canEditDocuments && path.startsWith('data/documents/') && index !== null
      ? (markup, language) => `<div data-document-text-path="${escapeHtml(path)}" data-document-text-index="${index}" data-document-text-language="${language}">${markup}</div>` : undefined;
    const images = !deferredDetails && image && entry.img
      ? imageMarkup(entry.img, [], { path, index, showRegions: false, eager: path === state.navigationRecord })
      : '';
    const content = `${title && entry.title ? `<p class="entry-title">${markdownLinks(entry.title, false)}</p>` : ''}${subheading && entry.subheading ? `<h3 class="entry-subheading">${markdownLinks(entry.subheading, false)}</h3>` : ''}${entryDate}${source && entry.source ? `<p class="source">${markdownLinks(entry.source, false)}</p>` : ''}${entry.url ? urlMarkup(entry.url) : ''}${entry.german || entry.latin || entry.english || entry.polish ? languageMarkup(entry, editableText, listRenderer) : ''}${images}${!deferredDetails && entry.diagram ? diagramMarkup(entry.diagram) : ''}${facts}`;
    if (!content) return '';
    return `<article class="entry"${anchor}>${content}</article>`;
  }

  function bookSections(entries) {
    return entries.reduce((sections, entry) => {
      if (entry.title || !sections.length) sections.push({ title: entry.title || '', label: entry.label || '', titleImage: entry.title ? entry.img : null, entries: [] });
      sections[sections.length - 1].entries.push(entry);
      return sections;
    }, []);
  }

  function renderDocument(doc, path, index, { hydrate = false } = {}) {
    const deferredDetails = !hydrate && state.active === 'documents' && path.startsWith('data/documents/');
    const allEntries = doc.entries || [];
    const entries = state.active === 'documents' && state.recordSource
      ? allEntries.filter((entry) => entryHasSource(entry, state.recordSource))
      : allEntries;
    const title = documentTitle(doc, path);
    const date = doc.date && formatDate(doc.date) !== title ? `<small>${escapeHtml(formatDate(doc.date))}</small>` : '';
    const labels = (Array.isArray(doc.label) ? doc.label : [doc.label]).map((label) => String(label || '').trim()).filter(Boolean);
    const labelKeys = labels.map((label) => label.toLocaleLowerCase());
    const canRemoveReview = labelKeys.some((label) => label !== 'to review' && !label.startsWith('proposed:'));
    const canEditLabels = state.canEditDocuments && path.startsWith('data/documents/');
    const labelEditor = canEditLabels && !labels.length
      ? `<button class="record-label-edit" type="button" data-edit-record-labels="${escapeHtml(path)}" aria-label="Add record labels" title="Add labels"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>`
      : '';
    const years = new Set(allEntries.flatMap((entry) => typeof entry.english === 'string'
      ? [...entry.english.matchAll(/(?<!\d)\d{4}(?!\d)/g)].map((match) => match[0]) : []));
    const splitButton = canEditLabels && years.size >= 3 && !labelKeys.includes('split')
      ? `<button class="record-split" type="button" data-split-document="${escapeHtml(path)}">Split</button>`
      : '';
    const deleteButton = canEditLabels
      ? `<button class="record-label-edit record-delete" type="button" data-delete-document="${escapeHtml(path)}" aria-label="Delete document" title="Delete document"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6"/></svg></button>`
      : '';
    const reviewLabels = Array.isArray(doc?.label) ? doc.label : [doc?.label];
    const hasReviewLabels = reviewLabels.some((label) => String(label || '').trim().toLocaleLowerCase() === 'to review');
    const needsMentionLabels = path.startsWith('data/documents/') && hasReviewLabels;
    const reviewLabelButton = canEditLabels || (state.focusedSourcesOnly && needsMentionLabels)
      ? `<button class="record-label-edit" type="button" data-show-review-labels="${escapeHtml(path)}" aria-label="Show label propositions" title="Show label propositions"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.6 9a2.5 2.5 0 1 1 4.1 1.9c-1 .8-1.7 1.2-1.7 2.6M12 17h.01"/></svg></button>`
      : '';
    const mentionLabels = needsMentionLabels ? `<div class="review-name-mentions" data-review-name-labels="${escapeHtml(path)}" aria-label="Labels in other documents where names are mentioned"></div>` : '';
    const mentionLabelTargets = needsMentionLabels ? ` data-review-label-path="${escapeHtml(path)}"` : '';
    const confidence = path.startsWith('data/documents/') ? confidencePercentage(doc) : null;
    const confidenceMarkup = confidence === null ? '' : `<small class="document-confidence">Confidence: ${confidence}%</small>`;
    const headingAside = labels.length || date || labelEditor || mentionLabels || confidenceMarkup ? `<div class="document-heading-aside"><div class="record-labels">${labels.map((label) => {
      const proposed = label.match(/^Proposed:\s*(\S.*)$/i)?.[1]?.trim();
      const edit = canEditLabels ? `<button class="record-label record-label-button" type="button" data-edit-record-labels="${escapeHtml(path)}" aria-label="Edit record labels: ${escapeHtml(label)}">${escapeHtml(label)}</button>` : `<span class="record-label">${escapeHtml(label)}</span>`;
      if (canEditLabels && canRemoveReview && label.toLocaleLowerCase() === 'to review') return `<span class="proposed-label"><button class="record-label-confirm" type="button" data-remove-review-label="${escapeHtml(path)}" aria-label="Remove to review label" title="Remove to review label"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>${edit}</span>`;
      return canEditLabels && proposed ? `<span class="proposed-label"><button class="record-label-confirm" type="button" data-confirm-proposed-label="${escapeHtml(path)}" data-proposed-label="${escapeHtml(label)}" aria-label="Accept proposed label: ${escapeHtml(proposed)}" title="Accept proposed label"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5L19 7"/></svg></button>${edit}</span>` : edit;
    }).join('')}${labelEditor}${reviewLabelButton}${splitButton}${deleteButton}</div>${confidenceMarkup}${mentionLabels}<span class="record-delete-status" role="status" aria-live="polite"></span>${date}</div>` : '';
    const url = doc.url ? urlMarkup(doc.url) : '';
    const year = documentYear(doc);
    const anchor = year ? ` id="year-${year}-${index}"` : '';
    if (path.startsWith('data/books/') || path.startsWith('data/notes/')) {
      const hasPolish = path.startsWith('data/books/') && allEntries.some((entry) => String(entry.polish || '').trim());
      return bookSections(entries).map((section, sectionIndex) => {
        const sectionTitle = section.title || (sectionIndex === 0 ? title : 'Untitled section');
        const titleImage = section.titleImage ? imageMarkup(section.titleImage, [], { title: sectionTitle, path, showRegions: false, direct: true }) : '';
        const sectionContent = section.entries.map((entry, entryIndex) => {
          const index = entries.indexOf(entry);
          const image = !(entryIndex === 0 && section.titleImage);
          if (!path.startsWith('data/books/')) return renderEntry(entry, { title: false, image, path, index });
          const previous = state.deferDocumentMarkupLinks;
          state.deferDocumentMarkupLinks = true;
          try {
            return renderEntry(entry, { title: false, image, path, index }).replace('<article class="entry"', `<article class="entry" data-book-entry-path="${escapeHtml(path)}" data-book-entry-index="${index}" data-book-entry-image="${image}"`);
          } finally { state.deferDocumentMarkupLinks = previous; }
        }).join('');
        const sectionLabels = (Array.isArray(section.label) ? section.label : [section.label])
          .map((label) => String(label || '').trim()).filter(Boolean);
        const label = sectionLabels.map((value) => `<span class="record-label">${escapeHtml(value)}</span>`).join('');
        const languageSwitch = hasPolish && sectionIndex === 0 ? `<label class="book-language-switch"><input type="checkbox" data-book-language ${state.bookLanguage === 'polish' ? 'checked' : ''}> Polski</label>` : '';
        return `<article class="document book-document">${languageSwitch}<div class="document-heading"><div><h2>${titleImage}${escapeHtml(sectionTitle)}${label}</h2>${sectionIndex === 0 ? url : ''}</div>${sectionIndex === 0 ? date : ''}</div>${sectionContent}</article>`;
      }).join('');
    }
    const research = state.showFacts && !deferredDetails && typeof doc.research === 'string' && doc.research.trim()
      ? `<section class="document-research" aria-label="Research"><h3>Research</h3><div class="document-research-text">${inlineMarkup(doc.research, false)}</div></section>`
      : '';
    const content = entries.map((entry) => renderEntry(entry, { path, index: allEntries.indexOf(entry), deferredDetails, documentDate: path.startsWith('data/documents/') ? doc.date || '' : '' })).join('');
    const documentFacts = path.startsWith('data/documents/') ? renderEntry({ facts: doc.facts, guesses: doc.guesses, mention: doc.mention }, { path, deferredDetails, documentDate: doc.date || '' }) : '';
    const important = labelKeys.includes('important') ? ' important' : '';
    const dimmed = !labelKeys.includes('uissigheim') && labelKeys.some((label) => distinctFamilies.has(label))
      ? ' dimmed' : '';
    const deferredPersonLinks = deferredDetails
      ? ` data-person-links-path="${escapeHtml(path)}" data-person-links-index="${index}"`
      : '';
    return `<article class="document${important}${dimmed}"${anchor}${mentionLabelTargets}${deferredPersonLinks}><div class="document-heading"><div><h2>${inlineMarkup(title, false)}</h2>${url}</div>${headingAside}</div>${research}${content}${documentFacts}</article>`;
  }

  function renderDocumentWithPersonLinks(doc, path, index) {
    const previous = state.deferPersonNameRecognition;
    const previousDeferredMarkupLinks = state.deferDocumentMarkupLinks;
    state.deferPersonNameRecognition = false;
    state.deferDocumentMarkupLinks = false;
    try { return renderDocument(doc, path, index, { hydrate: true }); }
    finally {
      state.deferPersonNameRecognition = previous;
      state.deferDocumentMarkupLinks = previousDeferredMarkupLinks;
    }
  }

  return { renderEntry, renderDocument, renderDocumentWithPersonLinks, reviewNameLabels, reviewNameLabelData, propositionDocuments };
}
