// The card catalogue, kept in memory: every card and set in one language, searchable without a
// connection. English is about 220 KB to download, Japanese 480 KB, so each loads when it's first needed.
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { briefOf, buildIndexInSlices } from '../shared/search.js';
import { api, SITE_URL } from './api';
import versions from './assetVersions';
import { useOnline } from './ui/useOnline';

const PROBLEM = 'The card list couldn’t be loaded. Check your connection and try again.';
const TIMEOUT_MS = 60000;
const NOT_LOADED = { catalogue: null, index: null, loading: false, error: null };

const states = {}; // lang -> { catalogue, index, loading, error }
const loads = {}; // lang -> the promise of the load under way
const listeners = new Set();

const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
function setState(lang, state) {
  states[lang] = { ...NOT_LOADED, ...state };
  listeners.forEach((fn) => fn());
}

async function download(lang) {
  // The version makes a new card list a new address, so nobody searches yesterday's from a cache.
  const url = `${SITE_URL}/data/catalogue-${lang}.json?v=${versions.data[lang] ?? ''}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    const catalogue = await response.json();
    keepOffline(url);
    return { catalogue, index: await buildIndexInSlices(catalogue) };
  } finally {
    clearTimeout(timer);
  }
}

/** On the very first visit the service worker starts after this download, so it's shown the file again (from the browser's cache). */
function keepOffline(url) {
  const worker = globalThis.navigator?.serviceWorker;
  if (!worker || worker.controller) return;
  worker.addEventListener('controllerchange', () => fetch(url).catch(() => {}), { once: true });
}

/** -> { catalogue, index }. Rejects with a message fit to show; calling it again tries again. */
export function loadCatalogue(lang = 'en') {
  const state = states[lang];
  if (state?.index) return Promise.resolve({ catalogue: state.catalogue, index: state.index });
  if (!loads[lang]) {
    setState(lang, { loading: true });
    loads[lang] = download(lang)
      .then(
        (loaded) => {
          setState(lang, loaded);
          return loaded;
        },
        (cause) => {
          setState(lang, { error: PROBLEM });
          throw new Error(PROBLEM, { cause });
        },
      )
      .finally(() => delete loads[lang]);
  }
  return loads[lang];
}

/** -> { catalogue, index, loading, error, retry }. Loads it unless `enabled` is false, and again once a lost connection is back. */
export function useCatalogue(lang, { enabled = true } = {}) {
  const read = () => states[lang] ?? NOT_LOADED;
  const state = useSyncExternalStore(subscribe, read, read);
  const online = useOnline();
  useEffect(() => {
    if (enabled) loadCatalogue(lang).catch(() => {});
  }, [lang, enabled, online]);
  const retry = useCallback(() => loadCatalogue(lang).catch(() => {}), [lang]);
  return { ...state, loading: state.loading || (enabled && !state.index && !state.error), retry };
}

/** The language a card or set id belongs to. */
export const langOfId = (id) => (String(id).startsWith('jp-') ? 'ja' : 'en');

const briefOfCard = (card) => ({
  id: card.id,
  lang: card.lang,
  name: card.name,
  number: card.number,
  setId: card.set?.id ?? null,
  setName: card.set?.name ?? '',
  setTotal: card.set?.total ?? null,
  image: card.imageSmall ?? card.image ?? null,
  rarity: card.rarity ?? null,
});

/** One card as lists show it, or null if there's no such card. */
export async function briefById(cardId) {
  if (!cardId) return null;
  const loaded = await loadCatalogue(langOfId(cardId)).catch(() => null);
  const found = loaded && briefOf(loaded.index, cardId);
  if (found) return found;
  try {
    return briefOfCard(await api.card(cardId));
  } catch (err) {
    if (loaded || err.status === 404) return null;
    throw err;
  }
}
