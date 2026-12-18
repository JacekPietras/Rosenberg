import { loadPreferences, savePreferences } from './state/preferences.js?v=5';
import { createRepository } from './data/repository.js?v=10';
import { parseRoute } from './state/route.js?v=2';
import { startViewer } from './viewer.js?v=276';

/**
 * Composition root for the browser viewer.
 *
 * The composition root owns startup dependencies; feature modules receive
 * them explicitly through the viewer entry point.
 */
export function startApplication() {
  const preferences = loadPreferences();
  const route = parseRoute(window.location);
  const repository = createRepository();

  return startViewer({
    route,
    repository,
    preferences,
    savePreferences: (nextPreferences) => savePreferences(nextPreferences),
  });
}
