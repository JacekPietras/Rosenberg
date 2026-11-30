import { escapeHtml } from '../rendering/html.js';
import { documentYear } from '../rendering/document-meta.js';

export function documentLabelCounts(documents) {
  const labels = new Map();
  for (const doc of documents) {
    const year = documentYear(doc);
    if (!doc || doc.deleted || !year || Number(year) > 2030) continue;
    const decade = Math.floor(Number(year) / 10) * 10;
    const values = Array.isArray(doc.label) ? doc.label : [doc.label];
    const seen = new Set();
    for (const value of values) {
      const label = String(value || '').trim();
      const key = label.toLocaleLowerCase();
      if (!label || seen.has(key) || key.startsWith('proposed:') || key === 'suspicious' || key === 'important' || key === 'unrelated') continue;
      seen.add(key);
      if (!labels.has(key)) labels.set(key, { label, counts: new Map() });
      const counts = labels.get(key).counts;
      counts.set(decade, (counts.get(decade) || 0) + 1);
    }
  }
  return labels;
}

export function renderDocumentLabelChart(labels) {
  const rank = (entry) => {
    const label = entry.label.toLocaleLowerCase();
    return label === 'to review' ? 0 : label === 'franken' ? 1 : 2;
  };
  const entries = [...labels.values()].sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
  if (!entries.length) return '<p>No dated, labelled documents available.</p>';
  const years = entries.flatMap((entry) => [...entry.counts.keys()]);
  const first = Math.min(...years), last = Math.max(...years);
  const count = (last - first) / 10 + 1;
  const totals = Array.from({ length: count }, (_, i) => entries.reduce((sum, entry) => sum + (entry.counts.get(first + i * 10) || 0), 0));
  const max = Math.max(...totals);
  const width = Math.max(500, count * 10 + 80);
  const height = 340, left = 50, right = width - 25, bottom = 290, top = 20;
  const blockWidth = (right - left) / count;
  const yAt = (value) => bottom - value / max * (bottom - top);
  const ticks = Array.from({ length: 5 }, (_, i) => {
    const value = Math.round(max * i / 4), y = yAt(value);
    return `<text x="${left - 7}" y="${y + 4}" text-anchor="end">${value}</text><line x1="${left}" x2="${right}" y1="${y}" y2="${y}"/>`;
  }).join('');
  const yearTicks = Array.from({ length: count }, (_, i) => {
    const year = first + i * 10;
    return year % 100 === 0 ? `<text x="${left + i * blockWidth}" y="${bottom + 18}" text-anchor="middle">${year}</text>` : '';
  }).join('');
  const otherEntries = entries.filter((entry) => !['to review', 'franken'].includes(entry.label.toLocaleLowerCase()));
  const color = (entry) => {
    const label = entry.label.toLocaleLowerCase();
    if (label === 'to review') return '#e33b3b';
    if (label === 'franken') return '#3185e0';
    const index = otherEntries.indexOf(entry);
    const lightness = otherEntries.length === 1 ? 55 : 30 + 50 * index / (otherEntries.length - 1);
    return `hsl(0 0% ${lightness}%)`;
  };
  const accumulated = Array(count).fill(0);
  const series = entries.map((entry, index) => {
    const blocks = Array.from({ length: count }, (_, i) => {
      const year = first + i * 10, value = entry.counts.get(year) || 0;
      const previous = accumulated[i];
      accumulated[i] += value;
      if (!value) return '';
      const y = yAt(accumulated[i]);
      return `<rect x="${left + i * blockWidth}" y="${y}" width="${blockWidth}" height="${yAt(previous) - y}"><title>${escapeHtml(entry.label)}: ${year === 2030 ? year : `${year}–${year + 9}`}: ${value} documents</title></rect>`;
    }).join('');
    return `<g class="statistics-series" data-statistics-series="${index}" style="--series-color:${color(entry)}">${blocks}</g>`;
  }).join('');
  const legend = entries.map((entry, index) => `<button type="button" class="statistics-legend-item" data-statistics-series="${index}" style="--series-color:${color(entry)}"><span aria-hidden="true"></span>${escapeHtml(entry.label)}</button>`).join('');
  return `<div class="statistics-chart-interactive"><div class="statistics-chart-scroll"><svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Document counts by label and decade"><g class="statistics-chart-grid">${ticks}${yearTicks}</g>${series}<text x="${width / 2}" y="${height - 5}" text-anchor="middle">Year (10-year blocks)</text><text transform="translate(14 ${(top + bottom) / 2}) rotate(-90)" text-anchor="middle">Label counts</text></svg></div><div class="statistics-chart-legend" aria-label="Document labels">${legend}</div></div>`;
}

export function setupDocumentLabelChart(container) {
  const chart = container.querySelector('.statistics-chart-interactive');
  if (!chart) return;
  const setActive = (target) => {
    const item = target?.closest?.('[data-statistics-series]');
    const active = item && chart.contains(item) ? item.dataset.statisticsSeries : null;
    chart.classList.toggle('has-highlight', active !== null);
    chart.querySelectorAll('[data-statistics-series]').forEach((element) => {
      element.classList.toggle('is-highlighted', active !== null && element.dataset.statisticsSeries === active);
    });
  };
  chart.addEventListener('pointerover', (event) => setActive(event.target));
  chart.addEventListener('pointerout', (event) => setActive(event.relatedTarget || document.activeElement));
  chart.addEventListener('focusin', (event) => setActive(event.target));
  chart.addEventListener('focusout', (event) => setActive(event.relatedTarget));
}
