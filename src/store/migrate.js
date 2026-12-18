// Brings over collections saved by older versions, which kept everything as one piece of JSON.
// The old copy is never changed or deleted.
import { addCopies } from '../../shared/merge.js';
import { manualFields, setIdOf } from './records';

const V2 = 'pokey-fire-v2';
const V1 = 'pokey-fire-demo-v1';

// Copies brought over are counted under this one name on every device, so running this again (say
// after the browser lost the database) and then restoring a backup doesn't double the collection.
const LEGACY_DEVICE = 'legacy';

/** A short fingerprint of some text. */
function fingerprint(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 33) ^ text.charCodeAt(i)) >>> 0;
  return `${text.length}-${h.toString(36)}`;
}

const everAdded = ({ n, v }) => (v + n) / 2;

const amount = (x) => (Number(x) > 0 ? Number(x) : null);

function toRecord(old, id) {
  const manual = Boolean(old.manual) || !old.cardId;
  const addedAt = Number(old.addedAt) || 0;
  const n = Math.max(1, Math.floor(Number(old.quantity) || 1));
  const fields = {
    ...manualFields({ name: String(old.name), now: addedAt }),
    cardId: old.cardId || null,
    setId: setIdOf(old.cardId),
    setName: old.setName || '',
    setTotal: old.setTotal ?? null,
    number: old.number || '',
    rarity: old.rarity || null,
    image: old.image || null,
    variant: old.variant || null,
    variantLabel: old.variantLabel || '',
    finish: ['normal', 'holofoil', 'reverse-holofoil'].find((f) => old.variant === f) || null,
    manual,
    marketPrice: manual ? null : amount(old.price),
    manualPrice: manual ? amount(old.price) : null,
    previousPrice: manual ? null : amount(old.previousPrice),
    priceSource: manual ? null : old.priceSource || (old.price ? 'tcgplayer' : null),
    priceEstimate: old.priceSource === 'cardmarket',
    priceAsOf: old.priceUpdated || null,
  };
  return { id, fields, updatedAt: addedAt, priceAt: Date.parse(old.priceUpdated) || 0, counts: { [LEGACY_DEVICE]: { n, v: n } } };
}

// The very first version had hand-typed cards only.
const fromV1 = (d) => ({
  theme: d.theme,
  name: d.name,
  priv: d.priv,
  items: (d.cards || []).map((c) => c && { id: c.id, name: c.name, setName: c.set, image: c.photo, variantLabel: 'Manual entry', price: c.raw, addedAt: Number(c.id), manual: true }),
});

/** { records, skipped } from an old saved state. `skipped` counts entries that made no sense. */
export function legacyRecords(state) {
  if (!Array.isArray(state.items)) throw new Error('No cards in the saved state');
  const records = new Map();
  let skipped = 0;
  for (const old of state.items) {
    if (!old || typeof old !== 'object' || !old.name) {
      skipped++;
      continue;
    }
    let id = String(old.id || `old-${fingerprint(JSON.stringify(old))}`).slice(0, 80);
    while (records.has(id)) id += '-2';
    records.set(id, toRecord(old, id));
  }
  return { records: [...records.values()], skipped };
}

function settingsOf(state) {
  const all = {
    // Light used to be the default rather than a choice.
    theme: state.theme === 'dark' ? 'dark' : 'system',
    name: typeof state.name === 'string' ? state.name : '',
    priv: Boolean(state.priv),
    share: state.share?.id && state.share?.key ? state.share : null,
    lastRefresh: state.lastRefresh || null,
    seenIntro: Boolean(state.name),
  };
  return Object.entries(all);
}

function parse(raw, convert) {
  const state = convert(JSON.parse(raw));
  return { state, ...legacyRecords(state) };
}

/** What an older version saved, as it is, or null. It can be imported. */
export const legacyText = (storage) => storage.getItem(V2).catch(() => null);

/**
 * storage is AsyncStorage (localStorage on the web); run(reads, change) is a transaction.
 * Returns { damaged, unread }: damaged if something couldn't be understood, unread if the old
 * copy couldn't be read at all (it's tried again next time).
 */
export async function migrateLegacy({ storage, run, now }) {
  let raws;
  try {
    raws = [await storage.getItem(V2), await storage.getItem(V1)];
  } catch {
    return { damaged: false, unread: true };
  }
  const marker = fingerprint(raws.map((raw) => raw || '').join('\n'));
  const done = (await run([['meta', 'migrated']], (tx) => tx.get('meta', 'migrated')?.value)).result;
  if ((!raws[0] && !raws[1]) || done?.marker === marker) return { damaged: false, unread: false };

  let found = null;
  let damaged = false;
  for (const [key, raw, convert] of [[V2, raws[0], (d) => d], [V1, raws[1], fromV1]]) {
    if (!raw || found) continue;
    try {
      found = parse(raw, convert);
    } catch {}
    if (!found || found.skipped) {
      damaged = true;
      // The original stays where it is too, so there's no harm if there's no room for the copy.
      try {
        await storage.setItem(`${key}-damaged-${now}`, raw);
      } catch {}
    }
  }

  const settings = found ? settingsOf(found.state) : [];
  const share = new Map(settings).get('share') ?? null;
  await run([['records'], ['meta', 'migrated'], ['meta', 'oldShares'], ...settings.map(([key]) => ['meta', key])], (tx) => {
    const before = tx.get('meta', 'migrated')?.value;
    if (before?.marker === marker) return; // another tab got here first
    for (const record of found?.records || []) {
      const known = tx.get('records', record.id);
      if (!known) tx.put('records', record.id, record);
      // A card we already know about is left alone, even if it was deleted since, except for copies
      // added meanwhile by the older version in a tab that was still open.
      const extra = known?.counts[LEGACY_DEVICE] ? record.counts[LEGACY_DEVICE].n - everAdded(known.counts[LEGACY_DEVICE]) : 0;
      if (extra > 0) tx.put('records', record.id, addCopies(known, LEGACY_DEVICE, extra));
    }
    // A link made since, by the older version in a tab that was still open, can be turned off with the other old ones.
    if (before?.settings && share && before.share !== undefined && before.share !== share.id) {
      const links = tx.get('meta', 'oldShares')?.value || [];
      tx.put('meta', 'oldShares', { value: [...links.filter((l) => l.id !== share.id), share] });
    }
    if (found && !before?.settings) for (const [key, value] of settings) if (!tx.get('meta', key)) tx.put('meta', key, { value, updatedAt: 1 });
    tx.put('meta', 'migrated', { value: { marker, settings: Boolean(found) || Boolean(before?.settings), share: found ? share?.id ?? null : before?.share } });
  });
  return { damaged, unread: false };
}
