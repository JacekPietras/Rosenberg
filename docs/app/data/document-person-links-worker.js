import { buildDocumentPersonPatterns, findPersonNameMentions } from './person-name-recognition.js?v=32';

self.onmessage = ({ data }) => {
  const { texts, titles, connectors, particles, names, byNames, places, personPatterns } = data;
  const patterns = buildDocumentPersonPatterns(texts, titles, connectors, particles, names, byNames, places);
  const mentions = texts.map((text) => [text, findPersonNameMentions(
    text, titles, connectors, particles, names, byNames, places, patterns.source, personPatterns, patterns.coordinated,
  )]);
  self.postMessage(mentions);
};
