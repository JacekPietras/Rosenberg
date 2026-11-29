import { escapeHtml } from '../rendering/html.js';
import { documentYear } from '../rendering/document-meta.js';

export function documentLabelCounts(documents) {
  const labels = new Map();
  for (const doc of documents) {
    const year = documentYear(doc);
    if (!doc || doc.deleted || !year) continue;
    const decade = Math.floor(Number(year) / 10) * 10;
    const values = Array.isArray(doc.label) ? doc.label : [doc.label];
    const seen = new Set();
    for (const value of values) {
      const label = String(value || '').trim();
      const key = label.toLocaleLowerCase();
      if (!label || seen.has(key)) continue;
      seen.add(key);
      if (!labels.has(key)) labels.set(key, { label, counts: new Map() });
      const counts = labels.get(key).counts;
      counts.set(decade, (counts.get(decade) || 0) + 1);
    }
  }
  return labels;
}

export function renderDocumentLabelChart(labels, selected) {
  const entry = labels.get(selected);
  if (!entry) return '<p>No dated, labelled documents available.</p>';
  const years = [...entry.counts.keys()];
  const first = Math.min(...years), last = Math.max(...years);
  const max = Math.max(...entry.counts.values());
  const width = Math.max(500, (last - first) / 10 * 48 + 100);
  const height = 280, left = 45, bottom = 235, top = 20;
  const count = (last - first) / 10 + 1;
  const step = (width - left - 15) / count;
  const bars = Array.from({ length: count }, (_, i) => {
    const year = first + i * 10, value = entry.counts.get(year) || 0;
    const x = left + i * step, barHeight = value / max * (bottom - top);
    return `<g><title>${year}–${year + 9}: ${value} documents</title><rect x="${x + step * .15}" y="${bottom - barHeight}" width="${step * .7}" height="${barHeight}"/><text x="${x + step / 2}" y="${bottom + 18}" text-anchor="middle">${year}</text></g>`;
  }).join('');
  const ticks = Array.from({ length: 5 }, (_, i) => {
    const value = Math.round(max * i / 4), y = bottom - value / max * (bottom - top);
    return `<text x="${left - 7}" y="${y + 4}" text-anchor="end">${value}</text><line x1="${left}" x2="${width - 15}" y1="${y}" y2="${y}"/>`;
  }).join('');
  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Documents labelled ${escapeHtml(entry.label)} by decade"><g class="statistics-chart-grid">${ticks}</g><g class="statistics-chart-bars">${bars}</g><text x="${width / 2}" y="${height - 5}" text-anchor="middle">Year (10-year blocks)</text></svg>`;
}
