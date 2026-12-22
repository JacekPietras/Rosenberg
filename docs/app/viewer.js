import { recordHasImages } from './screens/document-images.js';
import { buildRelationshipGraph, remapSourcePerson } from './data/relationships.js?v=14';
import { escapeHtml, urlMarkup } from './rendering/html.js';
import { imageLabels } from './image-labels.js';
import { formatDate, dateSortValue } from './rendering/dates.js';
import { renderPeopleTree, setupPeopleTreeZoom } from './screens/tree.js?v=127';
import { renderActiveScreen } from './screens/router-view.js?v=35';
import { documentAtMarker } from './components/document-navigation.js';
import { createDocumentRenderer } from './screens/documents.js?v=54';
import { hasProposedLabelFilter, meetsConfidenceThreshold } from './screens/document-confidence.js';
import { setupDocumentTextEditor } from './components/document-text-editor.js?v=2';
import { setupRecordLabelSelector } from './screens/record-label-selector.js?v=23';
import { setupImageLabelSelector } from './screens/image-label-selector.js?v=3';
import { parsePlaces, buildPlacePattern, parsePeople, buildPersonPattern } from './data/entities.js?v=91';
import { createSealScreen } from './screens/seals.js?v=8';
import { createImageScreen } from './screens/images.js?v=38';
import { createDataLoader } from './data/loader.js?v=44';
import { createEntityScreens } from './screens/entities.js?v=125';
import { createTabs } from './components/tabs.js?v=6';
import { setupControls } from './components/controls.js?v=61';
import { setupSealAnnotations as setupImageSealAnnotations } from './components/seal-annotations.js?v=7';
import { createMapScreen } from './screens/map.js?v=86';
import { setupImageLightbox as setupImageLightboxComponent } from './components/image-lightbox.js?v=132';
import { createMarkupRenderer } from './rendering/markup.js?v=105';
import { createImageRenderer } from './rendering/images.js?v=23';
import { documentLabelCounts, renderDocumentLabelChart, setupDocumentLabelChart } from './screens/document-statistics-chart.js?v=11';
import { documentTitle, documentYear, bookSortYear } from './rendering/document-meta.js';
import { createLanguageRenderer } from './rendering/languages.js';
import { createCitationIndex } from './data/citations.js';
import { requestPersonLinks } from './data/person-link-worker-client.js';
import { entryAnchor, documentNavigationUrl } from './rendering/navigation.js';
import { markSavedSnapshot } from './state/snapshot.js';
import { keepEntryInView } from './components/entry-scroll.js';

export function startViewer({ route = { active: 'books' }, repository, preferences, savePreferences: persistPreferences }) {
function savePreferences() {
  persistPreferences({
    active: state.active,
    place: state.place,
    person: state.person,
    record: state.record,
    recordLabels: state.recordLabels,
    toTranscribe: state.toTranscribe,
    hiddenRecordLabels: state.hiddenRecordLabels,
    sealNames: state.sealNames,
    sealType: state.sealType,
    imageRegions: state.imageRegions,
    language: state.language,
    showFacts: state.showFacts,
    familyView: state.familyView,
    familyFocus: state.familyFocus,
    darkMode: state.darkMode,
  });
}
const state = { manifest: null, active: preferences.active, place: preferences.place, person: preferences.person, record: preferences.record, recordSource: null, navigationRecord: null, navigationRecordSource: null, recordLabels: preferences.recordLabels, toTranscribe: preferences.toTranscribe, hiddenRecordLabels: preferences.hiddenRecordLabels, sealNames: preferences.sealNames, sealType: preferences.sealType, imageRegions: preferences.imageRegions || [], language: preferences.language, showFacts: preferences.showFacts, darkMode: preferences.darkMode, canEditDocuments: false, documents: new Map(), people: [], personRecords: [], places: [], calibrationCities: [], personPattern: null, placePattern: null, snapshot: '', yearHighlightCleanup: null, sealHighlightCleanup: null, sealMarkerCleanup: null, lastRenderedDocumentsYear: null };
state.confidenceThreshold = 90;
state.familyView = preferences.familyView || 'facts';
state.familyFocus = preferences.familyFocus || null;
state.changeFamilyFocus = async (focus) => {
  state.familyFocus = focus;
  savePreferences();
  await renderActive();
};
state.changeFamilyView = async (view) => {
  const previous = state.familyGraph;
  const { canRebuild, rebuildError } = state.familyGraph;
  state.familyGraph = buildRelationshipGraph(state.personRecords, { tree: state.tree, view, verification: state.familyVerification });
  Object.assign(state.familyGraph, { canRebuild, rebuildError });
  if (remapSourcePerson(state, previous)) synchronizePersonRoute();
  state.familyView = state.familyGraph.view;
  savePreferences();
  await renderActive();
};
function synchronizePersonRoute() {
  const url = new URL(location.href);
  if (state.person) url.searchParams.set('person', state.person);
  history.replaceState(null, '', url);
}
const DISTINCT_FAMILIES = new Set();
const MISSING_SOURCE_LABEL = 'missing source';
const MISSING_URL_LABEL = 'missing url';
const WITH_IMAGES_LABEL = 'with images';
const INGROSSATURBUECHER_LABEL = 'ingrossaturbuecher';
const INGROSSATURBUECHER_URL = /^https?:\/\/(?:www\.)?ingrossaturbuecher\.de(?::\d+)?(?:[/?#]|$)/i;
const INGROSSATURBUECHER_CITATION = /\b(?:ingrossaturb(?:uch|(?:ue|ü)cher)|MIB\s*\d+)\b/i;
let leafletMap = null;

function hasSource(source) {
  if (Array.isArray(source)) return source.some(hasSource);
  return typeof source === 'string' ? source.trim().length > 0 : source !== null && source !== undefined;
}

function recordHasMissingSource(path) {
  return (state.documents.get(path)?.entries || []).some((entry) => !hasSource(entry.source));
}

function recordHasMissingUrl(path) {
  return (state.documents.get(path)?.entries || []).some((entry) => !hasSource(entry.url));
}

function recordHasIngrossaturbuecher(path) {
  return (state.documents.get(path)?.entries || []).some((entry) => {
    if ([entry.source].flat().some((source) => INGROSSATURBUECHER_CITATION.test(source))) return true;
    if ([entry.url].flat().some((url) => INGROSSATURBUECHER_URL.test(url?.trim()))) return true;
    return [entry.img].flat().some((image) => {
      if (image?.deleted === true) return false;
      const src = typeof image === 'string' ? image : image?.src;
      return INGROSSATURBUECHER_URL.test(src?.trim());
    });
  });
}

function clearScreenCaches() {
  state.record = state.navigationRecord;
  state.recordSource = state.navigationRecordSource;
  state.recordLabels = [];
  state.toTranscribe = false;
  state.hiddenRecordLabels = ['distinct'];
  state.sealNames = [];
  state.sealType = null;
  state.lastRenderedDocumentsYear = null;
}

const $ = (selector) => document.querySelector(selector);
const REFRESH_INTERVAL = 30000;

if (route.document || route.tab || route.record) { state.place = null; state.person = null; }
if (route.active) state.active = route.active;
if (route.record) {
  state.record = route.record;
  state.navigationRecord = state.record;
}
if (route.source) {
  state.recordSource = route.source;
  state.navigationRecordSource = state.recordSource;
}
if (route.place) { state.place = route.place; state.person = null; }
if (route.person) { state.person = route.person; state.place = null; }
const requestedScreen = route.tab || route.document || (route.record ? route.active : null);
if (requestedScreen && requestedScreen !== preferences.active) clearScreenCaches();

function applyTheme() {
  document.documentElement.dataset.theme = state.darkMode ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', state.darkMode ? '#0d0f11' : '#f5f7fa');
  const themeToggle = $('#theme-toggle');
  if (themeToggle) {
    themeToggle.setAttribute('aria-pressed', String(state.darkMode));
    themeToggle.setAttribute('aria-label', state.darkMode ? 'Switch to light mode' : 'Switch to dark mode');
    themeToggle.setAttribute('title', state.darkMode ? 'Switch to light mode' : 'Switch to dark mode');
  }
}

function updateLanguageControl() {
  const languageToggle = $('#language-toggle');
  if (!languageToggle) return;
  const label = state.language === 'original' ? 'English with original text' : 'English only';
  languageToggle.setAttribute('aria-label', `Language: ${label}`);
  languageToggle.setAttribute('title', `Language: ${label}. Click to change`);
}

function updateFactsControl() {
  const factsToggle = $('#facts-toggle');
  if (!factsToggle) return;
  const label = state.showFacts ? 'Hide facts' : 'Show facts';
  factsToggle.setAttribute('aria-label', label);
  factsToggle.setAttribute('title', label);
  factsToggle.setAttribute('aria-pressed', String(state.showFacts));
}

if (location.hash.startsWith('#year-')) history.replaceState(null, '', `${location.pathname}${location.search}`);

function applyMermaidTheme() {
  if (typeof mermaid === 'undefined') return;
  mermaid.initialize({ startOnLoad: false, theme: state.darkMode ? 'dark' : 'default', themeVariables: state.darkMode ? { background: '#11161c', primaryColor: '#1a1e23', primaryTextColor: '#e8edf2', primaryBorderColor: '#526274', lineColor: '#8eb7ff', secondaryColor: '#15181c', tertiaryColor: '#1b2c47' } : {} });
}

applyTheme();
applyMermaidTheme();

let calibrationCitiesSaveQueue = Promise.resolve();

function saveCalibrationCities() {
  const operation = calibrationCitiesSaveQueue.then(async () => {
    const status = $('#map-save-status');
    try {
      if (status) { status.textContent = 'Saving…'; status.classList.remove('error'); }
      await repository.saveDocument('docs/assets/calibration-cities.json', mapScreen.calibrationCitiesForSave());
      if (status) status.textContent = 'Saved calibration point.';
    } catch (error) {
      if (status) { status.textContent = error.message; status.classList.add('error'); }
    }
  });
  calibrationCitiesSaveQueue = operation.catch(() => {});
  return operation;
}

document.addEventListener('error', (event) => {
  const image = event.target;
  if (!(image instanceof HTMLImageElement)) return;
  const fallback = image.dataset.fallbackSrc;
  if (!fallback || image.src === fallback) return;
  image.removeAttribute('data-fallback-src');
  image.src = fallback;
}, true);

function setupMentionNavigation(mentionClass, excludeSelector) {
  document.querySelectorAll(`.${mentionClass}[data-document-href]`).forEach((frame) => {
    const navigate = () => { window.location.href = frame.dataset.documentHref; };
    frame.addEventListener('click', (event) => {
      if (event.target.closest(excludeSelector)) return;
      navigate();
    });
    frame.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); navigate(); }
    });
  });
}

const tabs = createTabs({
  state,
  escapeHtml,
  clearScreenCaches,
  savePreferences,
  rerender: async () => {
    const needsMoreSources = state.focusedSourcesOnly || (state.sealSourcesOnly && state.active !== 'seals');
    if (needsMoreSources || state.active === 'tree') {
      if (needsMoreSources) $('#content').textContent = 'Loading sources…';
      await dataLoader.loadAll().catch(reportLoadError);
    }
    else await renderActive();
  },
});

function renderTabs() {
  tabs.render();
}

function recordLabelForPath(path) {
  return recordLabelsForPath(path).map((label) => label.toLocaleLowerCase());
}

function recordLabelsForPath(path) {
  const value = state.documents.get(path)?.label;
  return (Array.isArray(value) ? value : [value]).map((label) => String(label || '').trim()).filter(Boolean);
}

function recordNeedsTranscription(doc) {
  return doc?.transcribed !== true && doc?.deleted !== true && recordHasImages(doc);
}

function recordPathsInSourceScope(paths) {
  return state.recordSource
    ? paths.filter((path) => citationIndex.recordHasSource(path, state.recordSource))
    : paths;
}

function visibleRecordPaths(paths) {
  // The sidebar only offers filters represented by the current source scope.
  // Drop stale saved filters before applying them, otherwise they can hide
  // every document while leaving no visible control to clear the filter.
  const filterPaths = recordPathsInSourceScope(paths);
  const availableLabels = new Set(filterPaths.flatMap((path) => recordLabelForPath(path)));
  if (filterPaths.some((path) => recordLabelForPath(path).some((label) => DISTINCT_FAMILIES.has(label)))) availableLabels.add('distinct');
  if (filterPaths.some(recordHasMissingSource)) availableLabels.add(MISSING_SOURCE_LABEL);
  if (filterPaths.some(recordHasMissingUrl)) availableLabels.add(MISSING_URL_LABEL);
  if (filterPaths.some((path) => recordHasImages(state.documents.get(path)))) availableLabels.add(WITH_IMAGES_LABEL);
  if (filterPaths.some(recordHasIngrossaturbuecher)) availableLabels.add(INGROSSATURBUECHER_LABEL);
  const selectedBefore = state.recordLabels.length;
  const hiddenBefore = (state.hiddenRecordLabels || []).length;
  state.recordLabels = state.recordLabels.filter((label) => availableLabels.has(label));
  if (!hasProposedLabelFilter(state.recordLabels)) state.confidenceThreshold = 90;
  state.hiddenRecordLabels = (state.hiddenRecordLabels || []).filter((label) => availableLabels.has(label));
  if (state.recordLabels.length !== selectedBefore || state.hiddenRecordLabels.length !== hiddenBefore) savePreferences();
  const selected = new Set(state.recordLabels);
  const hidden = new Set(state.hiddenRecordLabels || []);
  const isToTranscribe = (path) => {
    const labels = recordLabelForPath(path);
    return recordNeedsTranscription(state.documents.get(path))
      && labels.includes('uissigheim')
      && !labels.includes('to review');
  };
  return filterPaths.filter((path) => {
    if (state.toTranscribe && !isToTranscribe(path)) return false;
    if (!meetsConfidenceThreshold(state.documents.get(path), state.recordLabels, state.confidenceThreshold)) return false;
    const labels = recordLabelForPath(path);
    const hasDistinctFamily = labels.some((label) => DISTINCT_FAMILIES.has(label));
    if (labels.some((label) => !DISTINCT_FAMILIES.has(label) && hidden.has(label))) return false;
    if (hasDistinctFamily && hidden.has('distinct')) return false;
    if (hidden.has(WITH_IMAGES_LABEL) && recordHasImages(state.documents.get(path))) return false;
    if (hidden.has(INGROSSATURBUECHER_LABEL) && recordHasIngrossaturbuecher(path)) return false;
    return !selected.size || [...selected].every((filter) => {
      if (filter === MISSING_SOURCE_LABEL) return recordHasMissingSource(path);
      if (filter === MISSING_URL_LABEL) return recordHasMissingUrl(path);
      if (filter === WITH_IMAGES_LABEL) return recordHasImages(state.documents.get(path));
      if (filter === INGROSSATURBUECHER_LABEL) return recordHasIngrossaturbuecher(path);
      if (filter === 'distinct') return hasDistinctFamily;
      return labels.includes(filter);
    });
  });
}

function documentStatistics(unrelated) {
  const counts = { total: unrelated, unrelated, review: 0, reviewProposed: 0, reviewUnproposed: 0, uissigheim: 0, transcribed: 0, withImage: 0, withoutImage: 0, other: 0 };
  for (const path of state.manifest.documents) {
    const doc = state.documents.get(path);
    if (!doc) continue;
    counts.total++;
    const labels = recordLabelForPath(path);
    if (doc.deleted) { counts.total--; continue; }
    if (labels.includes('to review') || labels.includes('new')) {
      counts.review++;
      if (labels.some((label) => /^proposed:/i.test(label))) counts.reviewProposed++;
      else counts.reviewUnproposed++;
    }
    else if (labels.includes('uissigheim') || !labels.length || labels.every((label) => label === 'important')) {
      counts.uissigheim++;
      if (doc.transcribed === true) counts.transcribed++;
      else if (recordNeedsTranscription(doc)) counts.withImage++;
      else counts.withoutImage++;
    }
    else counts.other++;
  }
  const images = (state.documents.get('data/images/images.json')?.entries || []).filter((entry) => !entry.deleted);
  const armorial = images.filter((entry) => imageLabels(entry).includes('armorial')).length;
  const effigy = images.filter((entry) => !imageLabels(entry).includes('armorial') && imageLabels(entry).includes('effigy')).length;
  const books = state.manifest.books.length;
  const seals = sealScreen.recordSealEntries().filter(({ sourcePath }) => {
    const labels = recordLabelForPath(sourcePath);
    return !state.documents.get(sourcePath)?.deleted && !labels.includes('to review') && !labels.includes('new')
      && (labels.includes('uissigheim') || !labels.length || labels.every((label) => label === 'important'));
  }).length;
  const number = (value) => value.toLocaleString();
  const node = (x, y, label, value) => `<g class="people-tree-node" transform="translate(${x} ${y})"><rect width="200" height="70" rx="6"/><text class="people-tree-name" x="100" y="25" text-anchor="middle">${label}</text><text class="people-tree-detail" x="100" y="52" text-anchor="middle">${number(value)}</text></g>`;
  const chartLabels = documentLabelCounts(state.manifest.documents.map((path) => state.documents.get(path)));
  return `<section class="statistics-page people-tree-wrap"><div class="people-tree"><svg viewBox="0 0 1700 820" width="1700" height="820" role="img" aria-label="Data statistics tree"><path class="people-tree-parent" d="M750 90 V120 H525 V150 M750 120 H1050 V150 M750 120 H1300 V150 M525 220 V250 H250 V290 M525 250 H650 V290 M650 360 V390 H350 V430 M650 390 H650 V430 M650 390 H950 V430 M950 500 V530 H950 V570 M950 530 H1200 V570 M650 500 V530 H200 V570 M650 530 H450 V570 M650 530 H700 V570 M200 640 V670 H325 V710 M450 640 V670 H325 M1300 220 V250 H1050 V290 M1300 250 H1300 V290 M1300 250 H1550 V290"/>${node(650, 20, 'Data', counts.total + books + images.length)}${node(425, 150, 'Documents', counts.total)}${node(950, 150, 'Books', books)}${node(1200, 150, 'Images', images.length)}${node(950, 290, 'Armorial', armorial)}${node(1200, 290, 'Effigy', effigy)}${node(1450, 290, 'Other', images.length - armorial - effigy)}${node(150, 290, 'Unrelated', counts.unrelated)}${node(550, 290, 'von Rosenberg', counts.total - counts.unrelated)}${node(250, 430, 'Other labels', counts.other)}${node(550, 430, 'Uissigheim', counts.uissigheim)}${node(850, 430, 'New, to review', counts.review)}${node(850, 570, 'With proposal', counts.reviewProposed)}${node(1100, 570, 'Without proposal', counts.reviewUnproposed)}${node(100, 570, 'Transcribed', counts.transcribed)}${node(350, 570, 'to transcribe', counts.withImage)}${node(600, 570, 'no image', counts.withoutImage)}${node(225, 710, 'Seals', seals)}</svg></div><div class="statistics-chart">${renderDocumentLabelChart(chartLabels)}</div></section>`;
}

document.addEventListener('change', async (event) => {
  if (!event.target.matches('[data-book-language]')) return;
  state.bookLanguage = event.target.checked ? 'polish' : 'english';
  await renderActive();
});

document.addEventListener('click', async (event) => {
  if (event.target.closest('[data-document-statistics]')) {
    event.preventDefault();
    state.yearHighlightCleanup?.();
    const content = document.querySelector('#content');
    content.textContent = 'Loading statistics…';
    try { content.innerHTML = documentStatistics(await repository.getDeletedDocumentCount()); setupPeopleTreeZoom(content); setupDocumentLabelChart(content); }
    catch (error) { content.textContent = `Could not load statistics: ${error.message}`; }
    window.scrollTo(0, 0);
  }
});

function renderYearSidebar(paths, allRecordPaths) {
  const labelPaths = recordPathsInSourceScope(allRecordPaths);
  const firstPathByYear = new Map();
  paths.forEach((path) => {
    const year = documentYear(state.documents.get(path));
    if (year && !firstPathByYear.has(year)) firstPathByYear.set(year, path);
  });
  const years = [...firstPathByYear.keys()].sort((left, right) => Number(left) - Number(right));
  const yearLinks = years.map((year) => {
    return `<a href="#" data-sidebar-type="year" data-path="${escapeHtml(firstPathByYear.get(year))}">${year}</a>`;
  }).join('');
  const labels = new Map();
  labelPaths.forEach((path) => {
    recordLabelsForPath(path).forEach((label) => {
      if (!DISTINCT_FAMILIES.has(label.toLocaleLowerCase()) && !labels.has(label.toLocaleLowerCase())) labels.set(label.toLocaleLowerCase(), { label, path });
    });
  });
  const distinctPath = labelPaths.find((path) => recordLabelForPath(path).some((label) => DISTINCT_FAMILIES.has(label)));
  if (distinctPath) labels.set('distinct', { label: 'Distinct', path: distinctPath });
  const missingSourceCount = labelPaths.filter(recordHasMissingSource).length;
  const missingUrlCount = labelPaths.filter(recordHasMissingUrl).length;
  const missingSourcePath = labelPaths.find(recordHasMissingSource);
  if (missingSourcePath) labels.set(MISSING_SOURCE_LABEL, { label: MISSING_SOURCE_LABEL, path: missingSourcePath, count: missingSourceCount });
  const missingUrlPath = labelPaths.find(recordHasMissingUrl);
  if (missingUrlPath) labels.set(MISSING_URL_LABEL, { label: MISSING_URL_LABEL, path: missingUrlPath, count: missingUrlCount });
  const imagePaths = labelPaths.filter((path) => recordHasImages(state.documents.get(path)));
  if (imagePaths.length) labels.set(WITH_IMAGES_LABEL, { label: WITH_IMAGES_LABEL, path: imagePaths[0] });
  const ingrossaturbuecherPath = labelPaths.find(recordHasIngrossaturbuecher);
  if (ingrossaturbuecherPath) labels.set(INGROSSATURBUECHER_LABEL, { label: 'MIB', path: ingrossaturbuecherPath });
  const transcriptionCount = labelPaths.filter((path) => {
    const labels = recordLabelForPath(path);
    return recordNeedsTranscription(state.documents.get(path)) && labels.includes('uissigheim') && !labels.includes('to review');
  }).length;
  const transcriptionLink = `<a href="#" class="${state.toTranscribe ? 'selected' : ''}" data-sidebar-type="transcribe">to transcribe (${transcriptionCount})</a>`;
  const labelLinks = [...labels]
    .sort(([leftKey, left], [rightKey, right]) => {
      const leftIsFamily = leftKey === 'distinct';
      const rightIsFamily = rightKey === 'distinct';
      if (leftIsFamily !== rightIsFamily) return leftIsFamily ? 1 : -1;
      return left.label.localeCompare(right.label, undefined, { sensitivity: 'base' });
    })
    .map(([key, { label, path, count: specialCount }]) => {
      const count = key === 'to review'
        ? labelPaths.filter((itemPath) => recordLabelForPath(itemPath).includes(key)).length
        : specialCount;
      const mode = state.hiddenRecordLabels.includes(key)
        ? 'exclude' : state.recordLabels.includes(key) ? 'include' : 'neutral';
      const prefix = mode === 'exclude' ? '× ' : mode === 'include' ? '+ ' : '';
      const modeLabel = mode === 'exclude' ? 'excluded' : mode === 'include' ? 'included' : 'neutral';
      const text = `${prefix + label}${count === undefined ? '' : ` (${count})`}`;
      return `<a href="#" class="record-filter record-filter-${mode}" aria-label="${escapeHtml(label)}: ${modeLabel}" title="${escapeHtml(modeLabel)} — click to change" data-sidebar-type="label" data-label="${escapeHtml(key)}" data-path="${escapeHtml(path)}">${escapeHtml(text)}</a>`;
    })
    .join('');
  const confidenceFilter = hasProposedLabelFilter(state.recordLabels)
    ? `<div class="confidence-filter"><label for="confidence-threshold">Minimum confidence</label><output for="confidence-threshold">${state.confidenceThreshold}%</output><input id="confidence-threshold" type="range" min="0" max="100" step="1" value="${state.confidenceThreshold}" aria-label="Minimum confidence percentage"></div>` : '';
  return `${yearLinks ? `<aside class="year-sidebar" aria-label="Documents by year"><nav>${yearLinks}</nav></aside>` : ''}<aside class="label-sidebar" aria-label="Document filters"><nav><a href="#statistics" data-document-statistics>Statistics</a>${transcriptionLink}${labelLinks}${confidenceFilter}</nav></aside>`;
}

function setupYearHighlight(paths) {
  state.yearHighlightCleanup?.();
  state.yearHighlightCleanup = null;
  const confidenceSlider = document.querySelector('#confidence-threshold');
  if (confidenceSlider) {
    confidenceSlider.addEventListener('input', () => {
      confidenceSlider.parentElement.querySelector('output').textContent = `${confidenceSlider.value}%`;
    });
    confidenceSlider.addEventListener('change', async () => {
      state.confidenceThreshold = Number(confidenceSlider.value);
      await renderActive();
      document.querySelector('#confidence-threshold')?.focus({ preventScroll: true });
    });
  }
  const links = [...document.querySelectorAll('.year-sidebar a, .label-sidebar a')];
  const targets = paths
    .map((path, index) => ({ path, element: document.getElementById(`year-${documentYear(state.documents.get(path))}-${index}`) }))
    .filter(({ element }) => element);
  if (!links.length) return;
  let selectedLink = null;
  let currentPath = null;
  const targetsByPath = new Map(targets.map((target) => [target.path, target]));

  links.forEach((link) => link.addEventListener('click', (event) => {
    event.preventDefault();
    if (link.dataset.sidebarType === 'transcribe') {
      state.toTranscribe = !state.toTranscribe;
      savePreferences();
      renderActive();
      return;
    }
    if (link.dataset.sidebarType === 'label') {
      const label = link.dataset.label;
      const wasExcluded = state.hiddenRecordLabels.includes(label);
      const wasIncluded = state.recordLabels.includes(label);
      state.hiddenRecordLabels = state.hiddenRecordLabels.filter((value) => value !== label);
      state.recordLabels = state.recordLabels.filter((value) => value !== label);
      // Every label cycles × → neutral → + → ×.
      const next = wasExcluded ? 'neutral' : wasIncluded ? 'exclude' : 'include';
      if (next === 'exclude') state.hiddenRecordLabels.push(label);
      if (next === 'include') state.recordLabels.push(label);
      savePreferences();
      renderActive();
      return;
    }
    const target = targetsByPath.get(link.dataset.path);
    if (!target) return;
    state.record = target.path;
    savePreferences();
    window.scrollTo(0, target.element.getBoundingClientRect().top + window.scrollY - 104);
  }));

  if (!targets.length) return;
  const update = () => {
    const current = documentAtMarker(targets);
    if (current.path === currentPath) return;
    currentPath = current.path;
    state.record = current.path;
    state.lastRenderedDocumentsYear = documentYear(state.documents.get(current.path));
    savePreferences();
    const year = current.element.id.match(/^year-(\d{4})-/)?.[1];
    const currentLabels = new Set(recordLabelForPath(current.path));
    links.forEach((link) => {
      if (link.dataset.sidebarType === 'transcribe') return;
      const active = link.dataset.sidebarType === 'year'
        ? link.textContent === year
        : currentLabels.has(link.dataset.label)
          || (link.dataset.label === MISSING_SOURCE_LABEL && recordHasMissingSource(current.path))
          || (link.dataset.label === MISSING_URL_LABEL && recordHasMissingUrl(current.path))
          || (link.dataset.label === WITH_IMAGES_LABEL && recordHasImages(state.documents.get(current.path)))
          || (link.dataset.label === INGROSSATURBUECHER_LABEL && recordHasIngrossaturbuecher(current.path));
      link.classList.toggle('active', active);
      if (active) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
      if (active && link !== selectedLink) {
        const nav = link.closest('nav');
        if (nav) {
          const item = link.getBoundingClientRect();
          const bounds = nav.getBoundingClientRect();
          if (item.top < bounds.top) nav.scrollTop -= bounds.top - item.top;
          else if (item.bottom > bounds.bottom) nav.scrollTop += item.bottom - bounds.bottom;
          if (item.left < bounds.left) nav.scrollLeft -= bounds.left - item.left;
          else if (item.right > bounds.right) nav.scrollLeft += item.right - bounds.right;
        }
        selectedLink = link;
      }
    });
  };

  window.addEventListener('scroll', update, { passive: true });
  state.yearHighlightCleanup = () => window.removeEventListener('scroll', update);
  update();
}

function restoreRecord(paths) {
  const index = paths.indexOf(state.record);
  if (index < 0) return;
  const target = document.getElementById(`year-${documentYear(state.documents.get(state.record))}-${index}`);
  if (target) window.scrollTo(0, target.getBoundingClientRect().top + window.scrollY - 104);
}

let entryScrollCleanup = null;
let scrolledEntryHash = null;
window.addEventListener('hashchange', () => { scrolledEntryHash = null; });
function scrollToEntryHash() {
  const hash = decodeURIComponent(location.hash.slice(1));
  if (!hash || hash === scrolledEntryHash) return;
  const target = document.getElementById(hash);
  if (target) {
    scrolledEntryHash = hash;
    entryScrollCleanup = keepEntryInView(target, $('#content'));
  }
}

const markupRenderer = createMarkupRenderer({ state });
const citationIndex = createCitationIndex({ state });
const imageRenderer = createImageRenderer({ state });
const languageRenderer = createLanguageRenderer({ state, markdownMarkup: markupRenderer.markdownMarkup });
const documentRenderer = createDocumentRenderer({
  state,
  formatDate,
  escapeHtml,
  markdownLinks: markupRenderer.markdownLinks,
  inlineMarkup: markupRenderer.inlineMarkup,
  urlMarkup,
  languageMarkup: languageRenderer.languageMarkup,
  treeMarkup: markupRenderer.treeMarkup,
  imageMarkup: imageRenderer,
  diagramMarkup: markupRenderer.diagramMarkup,
  entryAnchor,
  entryHasSource: citationIndex.entryHasSource,
  documentTitle,
  documentYear,
  getPeople: () => state.people,
  distinctFamilies: DISTINCT_FAMILIES,
});
state.renderReviewNameLabels = documentRenderer.reviewNameLabels;
state.propositionDocuments = documentRenderer.propositionDocuments;

const sealScreen = createSealScreen({
  state,
  formatDate,
  escapeHtml,
  titleMarkup: markupRenderer.inlineMarkup,
  urlMarkup,
  markdownLinks: markupRenderer.markdownLinks,
  imageMarkup: imageRenderer,
  recordForSource: citationIndex.recordForSource,
  getDocuments: () => state.documents,
  savePreferences,
  rerender: renderActive,
  requestOwnerLinks: typeof Worker === 'function' ? (texts) => requestPersonLinks(state, texts).result : null,
});
const imageScreen = createImageScreen({ state, escapeHtml, formatDate, imageMarkup: imageRenderer, titleMarkup: markupRenderer.inlineMarkup, savePreferences, rerender: renderActive });

const entityScreens = createEntityScreens({
  state,
  getDocuments: () => state.documents,
  getPlaces: () => state.places,
  getPeople: () => state.people,
  buildPlacePattern,
  buildPersonPattern,
  escapeHtml,
  inlineMarkup: markupRenderer.inlineMarkup,
  markdownLinks: markupRenderer.markdownLinks,
  formatDate,
  dateSortValue,
  documentTitle,
  documentNavigationUrl,
  displayedLanguagesFor: languageRenderer.displayedLanguagesFor,
  imageMarkup: imageRenderer,
  distinctFamilies: DISTINCT_FAMILIES,
});

const mapScreen = createMapScreen({
  state,
  escapeHtml,
  getMap: () => leafletMap,
  setMap: (map) => { leafletMap = map; },
  saveCalibrationCities,
});

async function renderActive() {
  entryScrollCleanup?.();
  entryScrollCleanup = null;
  if (state.active === 'tree' && !state.person && !state.place && !state.sourceLoading && !state.treeLoading && state.familyGraph?.generated && (repository.revision || 0) !== state.familyRepositoryRevision) {
    return dataLoader.loadAll();
  }
  return renderActiveScreen({
    state,
    content: $('#content'),
    status: $('#status'),
    leafletMap,
    destroyMap: () => { leafletMap?.remove(); leafletMap = null; },
    renderPersonPage: entityScreens.renderPersonPage,
    renderEntityFactsWithLinks: entityScreens.renderEntityFactsWithLinks,
    setupPersonMap: mapScreen.setupPersonMap,
    renderPlacePage: entityScreens.renderPlacePage,
    renderSealsPage: sealScreen.renderSealsPage,
    setupSealOwnerLinks: sealScreen.setupSealOwnerLinks,
    renderPeopleTree: (people, documents, options) => renderPeopleTree(people, documents, { ...options, places: state.places, inlineMarkup: markupRenderer.inlineMarkup }),
    setupPeopleTreeZoom,
    renderMapPage: mapScreen.renderMapPage,
    setupMap: mapScreen.setupMap,
    renderImagesPage: imageScreen.renderImagesPage,
    setupImageFilters: imageScreen.setupImageFilters,
    visibleRecordPaths,
    documentYear,
    renderYearSidebar,
    renderDocument: documentRenderer.renderDocument,
    renderDocumentWithPersonLinks: documentRenderer.renderDocumentWithPersonLinks,
    renderBookEntry: documentRenderer.renderEntry,
    renderReviewNameLabels: documentRenderer.reviewNameLabels,
    setupSealAnnotations: () => setupImageSealAnnotations({ state }),
    setupSealHighlight: sealScreen.setupSealHighlight,
    restoreRecord,
    setupYearHighlight,
    scrollToEntryHash,
    setupMentionNavigation,
    mermaid: typeof mermaid === 'undefined' ? null : mermaid,
  });
}

const dataLoader = createDataLoader({
  repository,
  state,
  parsePlaces,
  parsePeople,
  buildPlacePattern,
  buildPersonPattern,
  bookSortYear,
  recordHasMissingSource,
  recordHasMissingUrl,
  distinctFamilies: DISTINCT_FAMILIES,
  savePreferences,
  renderTabs,
  renderActive,
  onPersonReassigned: synchronizePersonRoute,
});
state.rebuildFamilyGraph = () => dataLoader.rebuildFamilyGraph();
state.loadDocumentCollection = () => dataLoader.loadAll({ full: true });

async function loadAll() {
  return dataLoader.loadAll();
}

async function refreshIfChanged() {
  if (state.active === 'documents' && !state.person && !state.place) return;
  if ($('#image-lightbox')?.open) return;
  try {
    const files = await repository.getRepositoryFiles();
    if ($('#image-lightbox')?.open) return;
    if (JSON.stringify(files) !== state.snapshot) {
      await loadAll();
    }
  } catch (error) {
    // A temporary network failure should not interrupt the next refresh attempt.
    console.warn('Could not check for data updates:', error);
  }
}

setupControls({ state, repository, updateLanguageControl, updateFactsControl, applyTheme, applyMermaidTheme, savePreferences, rerender: renderActive });

setupImageLightboxComponent({ state, repository, rerender: renderActive, markSaved: (path, version) => markSavedSnapshot(state, path, version) });
setupRecordLabelSelector({ state, repository, rerender: renderActive, escapeHtml, distinctFamilies: DISTINCT_FAMILIES, markSaved: (path, version) => markSavedSnapshot(state, path, version) });
setupDocumentTextEditor({ state, repository, renderText: markupRenderer.treeMarkup, markSaved: (path, version) => markSavedSnapshot(state, path, version) });
setupImageLabelSelector({ state, repository, rerender: renderActive, escapeHtml, markSaved: (path, version) => markSavedSnapshot(state, path, version) });
repository.isLocalServer().then((isLocal) => {
  state.canEditDocuments = isLocal;
  if (isLocal && state.manifest) renderActive();
});

function reportLoadError(error) {
  $('#status').textContent = `Could not load data: ${error.message}`;
  $('#status').classList.add('error');
}

loadAll().catch(reportLoadError);

setInterval(refreshIfChanged, REFRESH_INTERVAL);
}
