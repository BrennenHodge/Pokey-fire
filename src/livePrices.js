// Today's prices for cards on screen. Asking for one card at a time from many places costs one
// request: calls made within a moment of each other are joined, and answers are kept for half an hour.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { defaultVariant, needsChoice } from '../shared/variants.js';
import { api } from './api';
import { useOnline } from './ui/useOnline';

const JOIN_MS = 50;
const MAX_IDS = 100; // what the server takes in one request
const KEEP_MS = 30 * 60 * 1000;
// Having no price may be a passing problem, so it's checked again sooner.
const KEEP_NONE_MS = 5 * 60 * 1000;

const known = new Map(); // id -> { variants: [Variant] | null, at }
const asking = new Map(); // id -> the request it's part of
let next = null; // the request being put together
const listeners = new Set();

const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

function isFresh(id) {
  const entry = known.get(id);
  return Boolean(entry) && Date.now() - entry.at < (entry.variants ? KEEP_MS : KEEP_NONE_MS);
}

async function ask(ids) {
  const { prices } = await api.prices(ids);
  const at = Date.now();
  for (const id of ids) known.set(id, { variants: prices[id]?.variants?.length ? prices[id].variants : null, at });
  listeners.forEach((fn) => fn());
}

async function send(request) {
  await new Promise((resolve) => setTimeout(resolve, JOIN_MS));
  next = null;
  const ids = [...request.ids];
  const batches = [];
  for (let i = 0; i < ids.length; i += MAX_IDS) batches.push(ids.slice(i, i + MAX_IDS));
  const results = await Promise.allSettled(batches.map(ask));
  ids.forEach((id) => asking.delete(id));
  const problem = results.find((r) => r.status === 'rejected');
  if (problem) throw problem.reason;
}

function request(id) {
  if (!asking.has(id)) {
    if (!next) {
      next = { ids: new Set() };
      next.done = send(next);
    }
    next.ids.add(id);
    asking.set(id, next.done);
  }
  return asking.get(id);
}

/** -> Map of id -> [Variant], without the cards that have no price. Rejects only when nothing at all is known. */
export async function fetchPrices(ids) {
  const wanted = [...new Set(ids.filter(Boolean))];
  const requests = new Set(wanted.filter((id) => !isFresh(id)).map(request));
  const results = await Promise.allSettled(requests);
  const problem = results.find((r) => r.status === 'rejected');
  const found = wanted.filter((id) => known.has(id));
  if (problem && !found.length) throw problem.reason;
  return new Map(found.filter((id) => known.get(id).variants).map((id) => [id, known.get(id).variants]));
}

/** What's known now, as a Map that stays the same object until something in it changes. */
function reader(ids) {
  let last = new Map();
  return () => {
    const same = ids.every((id) => last.get(id) === known.get(id)?.variants);
    if (!same) last = new Map(ids.filter((id) => known.has(id)).map((id) => [id, known.get(id).variants]));
    return last;
  };
}

/**
 * -> { prices: Map of id -> [Variant] or null (looked up, none), loading, error, retry }. A card that
 * hasn't been looked up yet isn't in the Map. `delay` (ms) skips the lookup for cards that leave the screen at once.
 */
export function usePriceLookup(ids, { delay = 0 } = {}) {
  const key = ids.filter(Boolean).join('|');
  const wanted = useMemo(() => (key ? key.split('|') : []), [key]);
  const read = useMemo(() => reader(wanted), [wanted]);
  const prices = useSyncExternalStore(subscribe, read, read);
  const online = useOnline();
  const [tries, setTries] = useState(0);
  const [done, setDone] = useState({ wanted: null, error: null });
  useEffect(() => {
    let live = true;
    const finish = (error) => live && setDone({ wanted, error });
    const timer = setTimeout(() => fetchPrices(wanted).then(() => finish(wanted.every((id) => known.has(id)) ? null : 'Some prices couldn’t be loaded.'), (err) => finish(err.message)), delay);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [wanted, delay, online, tries]);
  const retry = useCallback(() => {
    setDone({ wanted: null, error: null });
    setTries((n) => n + 1);
  }, []);
  const settled = done.wanted === wanted;
  return { prices, loading: !settled && prices.size < wanted.length, error: settled ? done.error : null, retry };
}

/** -> Map of id -> [Variant] or null (looked up, none). See usePriceLookup. */
export const usePrices = (ids, options) => usePriceLookup(ids, options).prices;

/**
 * The price a list shows for a card: { value, estimate, from }, or null while it isn't known.
 * `from` means there are dearer printings. A saved card shows what the collection says it's worth.
 */
export function listPrice(card, variants) {
  if ('marketPrice' in card) return { value: card.price ?? null, estimate: Boolean(card.priceEstimate), from: false };
  const list = variants === undefined ? card.prices?.variants : variants;
  if (list === undefined) return null;
  const variant = defaultVariant(list, card.suggestedVariant);
  return { value: variant?.price ?? null, estimate: Boolean(variant?.estimate), from: variant?.price != null && !card.suggestedVariant && needsChoice(list) };
}
