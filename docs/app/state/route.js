export function parseRoute(location = window.location) {
  const params = new URLSearchParams(location.search);
  const rawTab = params.get('tab') || null;
  const tab = rawTab === 'letters' ? 'documents' : rawTab;
  const normalizePath = (path) => path?.replace(/^data\/letters\//, 'data/documents/');
  const document = normalizePath(params.get('document') || null);
  return {
    active: tab || document || 'books',
    tab,
    document,
    record: normalizePath(params.get('record') || params.get('letter') || null),
    source: params.get('source') || null,
    place: params.get('place') || null,
    person: params.get('person') || null,
    hash: decodeURIComponent(location.hash.slice(1)),
  };
}
