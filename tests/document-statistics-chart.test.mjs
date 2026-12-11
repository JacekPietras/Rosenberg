import test from 'node:test';
import assert from 'node:assert/strict';
import { moduleUrl } from './browser-module.mjs';

const { documentLabelCounts, renderDocumentLabelChart } = await import(await moduleUrl(new URL('../docs/app/screens/document-statistics-chart.js', import.meta.url)));

test('Uissigheim is counted and highlighted as the primary family', () => {
  const labels = documentLabelCounts([
    { date: '1301', label: 'Uissigheim' },
    { date: '1302', label: ['uissigheim', 'Schenk'] },
    { date: '1303', label: 'to review' },
    { date: '1304', label: 'Proposed: Uissigheim' },
  ]);
  assert.equal(labels.get('uissigheim').counts.get(1300), 2);
  const html = renderDocumentLabelChart(labels);
  assert.match(html, /--series-color:#3185e0[^>]*><rect[^>]*><title>Uissigheim: 1300–1309: 2 documents/);
  assert.ok(html.indexOf('>to review</button>') < html.indexOf('>Uissigheim</button>'));
  assert.ok(html.indexOf('>Uissigheim</button>') < html.indexOf('>Schenk</button>'));
  assert.doesNotMatch(html, /Proposed: Uissigheim/);
});
