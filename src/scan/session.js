// The scanning session in progress: what's in the tray.
import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react';
import { api } from '../api';
import { applyImport, collection, getSetting, importText, scanQueue, setSetting, useItems, useScanQueue, useSetting } from '../store';
import { formatCsv } from '../store/csv';
import { isOnline } from '../store/events';
import { savesData, willKeep } from './access';
import { createPipeline } from './pipeline';
import { recognizer } from './recognizer';

export const SCAN_DEFAULTS = {
  mode: 'single', // or 'binder': nine cards to a photo
  lang: 'en', // or 'ja'
  finish: 'auto', // or one that every card in the batch has: 'normal', 'holofoil', 'reverse-holofoil'
  autoAdd: true, // false: only look cards up
  autoCapture: true,
  sound: true, // a shutter click, and a cash register for each card found
};

const options = () => ({ ...SCAN_DEFAULTS, ...getSetting('scan') });

/** [options, change(patch)] */
export function useScanOptions() {
  const [saved, set] = useSetting('scan');
  return [{ ...SCAN_DEFAULTS, ...saved }, (patch) => set((current) => ({ ...SCAN_DEFAULTS, ...current, ...patch }))];
}

// Only needed without a connection, so it isn't loaded with the app.
const briefById = async (id) => (await import('../catalogue')).briefById(id);

// Another tab may be working on the same photo.
async function exclusive(name, task) {
  const { locks } = globalThis.navigator ?? {};
  if (!locks) return task();
  return locks.request(`pokey-fire-scan-${name}`, { ifAvailable: true }, (lock) => (lock ? task() : null));
}

export const session = createPipeline({ recognizer, api, collection, scanQueue, options, briefById, exclusive, isOnline });

// ---- The tray survives the app being closed for a while ----

const KEPT_MS = 6 * 3_600_000;
let keeping = false;

/** What's worth keeping of an entry. Prices are only needed for choosing a printing, and for a card that isn't owned. */
function slim({ scans, status, at, card: { prices, ...card }, variant, itemId, copies, choice, thumb }) {
  return { scans, status, at, card: choice || status === 'looked' ? { ...card, prices } : card, variant, itemId, copies, choice, thumb: card.image || card.imageSmall ? null : thumb };
}

function keepSession() {
  if (keeping) return;
  keeping = true;
  const kept = getSetting('scanSession');
  if (kept && Date.now() - kept.at < KEPT_MS) session.restore(kept);
  let { entries } = session.get();
  let timer;
  session.subscribe(() => {
    if (session.get().entries === entries) return;
    entries = session.get().entries;
    clearTimeout(timer);
    timer = setTimeout(() => setSetting('scanSession', { at: Date.now(), entries: entries.filter((e) => e.status === 'saved' || e.status === 'looked').map(slim) }), 250);
  });
}

export function useScanSession() {
  const items = useItems();
  const queue = useScanQueue();
  useEffect(keepSession, []);
  useLayoutEffect(() => session.follow(items), [items, queue]);
  return useSyncExternalStore(session.subscribe, session.get, session.get);
}

/** Keeps a card in a language we have no prices for, under the name read off it. */
export async function keepUnpriced(ref, { name, setName, number, setTotal, lang }) {
  const row = [name, setName ?? '', number ? `${number}${setTotal ? `/${setTotal}` : ''}` : '', lang];
  await applyImport(importText(formatCsv([['Name', 'Set', 'Number', 'Language'], row.map(String)]), 'scan.csv'));
  await session.discard(ref);
}

// ---- Recognising cards on this device ----

const FIRST_RETRY_MS = 30_000;
const LONGEST_RETRY_MS = 600_000;

let loading = false;
let failures = 0;
let notBefore = 0;
let timer = null;
const watchers = new Set();
function setLoading(on) {
  loading = on;
  watchers.forEach((fn) => fn());
}
const watch = (fn) => {
  watchers.add(fn);
  return () => watchers.delete(fn);
};

/** The download is the owner's to allow: they're paying for the data, and haven't said. */
const needsAsking = () => savesData() && !getSetting('scanReady') && getSetting('scanDownload') == null;

/** Gets on-device recognition ready in the background. Until then, and if it can't be, cards are identified by the server. */
export async function prepareRecognizer() {
  if (!recognizer.supported || recognizer.ready || loading || Date.now() < notBefore || getSetting('scanDownload') === false || needsAsking()) return;
  clearTimeout(timer);
  setLoading(true);
  try {
    await willKeep();
    if (getSetting('scanDownload') === false) return;
    await recognizer.load();
    failures = 0;
    setSetting('scanReady', true);
  } catch {
    const ms = Math.min(LONGEST_RETRY_MS, FIRST_RETRY_MS * 2 ** failures++);
    notBefore = Date.now() + ms;
    timer = setTimeout(prepareRecognizer, ms);
    timer.unref?.();
  } finally {
    setLoading(false);
  }
}

/** Tries again now if it failed before. */
export function retryRecognizer() {
  if (!failures) return;
  notBefore = 0;
  prepareRecognizer();
}

/** { on, set(on), notice: 'ask' before the first download, 'getting' during it, otherwise null } */
export function useScanDownload() {
  const [wanted] = useSetting('scanDownload');
  const [had] = useSetting('scanReady');
  const getting = useSyncExternalStore(watch, () => loading, () => loading);
  const ask = recognizer.supported && needsAsking();
  return {
    on: wanted !== false && !ask,
    notice: !recognizer.supported || had || wanted === false ? null : ask ? 'ask' : getting ? 'getting' : null,
    async set(on) {
      await setSetting('scanDownload', on);
      notBefore = 0;
      if (on) prepareRecognizer();
      else recognizer.unload();
    },
  };
}
