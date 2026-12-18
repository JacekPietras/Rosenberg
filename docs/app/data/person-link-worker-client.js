export function requestPersonLinks(state, texts) {
  const worker = new Worker(new URL('./document-person-links-worker.js', import.meta.url), { type: 'module' });
  const result = new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => resolve(data);
    worker.onerror = (error) => reject(new Error(error.message || 'Person name recognition failed'));
    worker.postMessage({
      texts, places: state.places, titles: state.personNameTitlesText, connectors: state.nameConnectorsText,
      particles: state.nobiliaryParticlesText, names: state.personNamesText, byNames: state.byNamesText,
      personPatterns: state.personPattern,
    });
  }).finally(() => worker.terminate());
  return { worker, result };
}
