export function parseRoute(location = window.location) {
  const params = new URLSearchParams(location.search);
  const rawTab = params.get('tab') || null;
  const tab = rawTab === 'letters' ? 'documents' : rawTab;
  const normalizePath = (path) => path?.replace(/^data\/letters\//, 'data/documents/');
  const document = normalizePath(params.get('document') || null);
  const recordPath = normalizePath(params.get('record') || params.get('letter') || null);
  const record = recordPath && !recordPath.includes('/') ? `data/documents/${recordPath}` : recordPath;
  return {
    active: tab || document || (record ? 'documents' : 'books'),
    tab,
    document,
    record,
    source: params.get('source') || null,
    place: params.get('place') || null,
    person: params.get('person') || null,
    hash: decodeURIComponent(location.hash.slice(1)),
  };
}
