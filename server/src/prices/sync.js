// The daily price update. tcgcsv publishes TCGplayer's prices once a day, one file per group (a set
// or promo series) in categories 3 (English) and 85 (Japanese). A run works through the groups and
// remembers where it got to, so a run that hits its limits carries on in the next one. The product
// lists aren't needed here: card-to-product links are built by scripts/build-catalogue.mjs.
import { cardmarketIds } from '../catalogue.js';
import { syncCardmarket } from './cardmarket.js';
import { fetchOk, wait } from './fetch.js';
import { refreshRate } from './fx.js';
import { addDay, dayNumber } from './history.js';
import { historyKey, pricesKey } from './keys.js';

const TCGCSV = 'https://tcgcsv.com';
const CATEGORIES = [3, 85];
const STATE_KEY = 'sync/state';
const GAP_MS = 100;
const SAVE_EVERY = 5;
const GIVE_UP_AFTER = 5; // errors in a row: the source is down
const PASS_EVERY_MS = 20 * 3600 * 1000; // at most one full pass a day

/** TCGplayer's price name as used in variant keys: "1st Edition Holofoil" -> "1st-edition-holofoil". */
export const finishKeyOf = (subTypeName) => String(subTypeName).toLowerCase().replace(/[^a-z0-9]+/g, '-');

// tcgcsv's price list -> { [productId]: { [finishKey]: [market, low, mid, high] } }
export function groupRows(results) {
  const rows = {};
  for (const p of results) {
    (rows[p.productId] ||= {})[finishKeyOf(p.subTypeName)] = [p.marketPrice ?? null, p.lowPrice ?? null, p.midPrice ?? null, p.highPrice ?? null];
  }
  return rows;
}

/**
 * Runs the update until it is finished or a limit is reached.
 * Resolves to { done, processed, remaining, errors }; call it again later while `done` is false.
 */
export async function runSync(services, { maxRequests = Infinity, deadlineMs = Infinity, log = () => {} } = {}) {
  const started = Date.now();
  const today = new Date(started).toISOString().slice(0, 10);
  const errors = [];
  let requests = 0;
  let processed = 0;
  let lastRequest = 0;
  const outOfTime = () => requests >= maxRequests || Date.now() - started >= deadlineMs;
  const get = async (path) => {
    const pause = lastRequest + GAP_MS - Date.now();
    if (pause > 0) await wait(pause);
    lastRequest = Date.now();
    requests += 1;
    const res = await fetchOk(`${TCGCSV}${path}`, { timeout: 15000 });
    if (!res.ok) throw new Error(`HTTP ${res.status} from tcgcsv ${path}`);
    return res;
  };
  const fail = (what, err) => {
    errors.push(`${what}: ${err.message}`);
    log(`${what}: ${err.message}`);
  };

  const state = { queue: [], ...JSON.parse((await services.blobs.get(STATE_KEY)) || 'null') };
  const save = () => services.blobs.put(STATE_KEY, JSON.stringify(state));
  if (state.rateDay !== today) {
    requests += 1;
    await refreshRate(services);
    state.rateDay = today;
  }

  const useTcgcsv = services.vars.TCGCSV_OFF !== '1';
  if (useTcgcsv) await updateGroups();
  // Last, because it is the heaviest: if it ever runs out of resources, the night's other prices are in.
  if ((!useTcgcsv || !state.queue.length) && !outOfTime()) await updateCardmarket();
  await save();
  const remaining = useTcgcsv ? state.queue.length : 0;
  return { done: remaining === 0 && state.cardmarketDay === today && !(useTcgcsv && !state.updated), processed, remaining, errors };

  async function startPass() {
    if (state.passAt && started - state.passAt < PASS_EVERY_MS) return;
    const updated = (await (await get('/last-updated.txt')).text()).trim();
    if (updated === state.updated) return;
    const queue = [];
    for (const category of CATEGORIES) {
      const { results } = await (await get(`/tcgplayer/${category}/groups`)).json();
      for (const g of results) queue.push([category, g.groupId]);
    }
    Object.assign(state, { updated, passAt: started, queue });
    log(`${queue.length} groups to update (prices of ${updated})`);
  }

  async function updateGroups() {
    if (!state.queue.length) {
      try {
        await startPass();
      } catch (err) {
        return fail('tcgcsv', err);
      }
    }
    const asOf = state.updated && new Date(state.updated).toISOString();
    const retry = [];
    let failedInARow = 0;
    while (state.queue.length && !outOfTime() && failedInARow < GIVE_UP_AFTER) {
      const [category, group, attempts = 0] = state.queue.shift();
      try {
        const { results } = await (await get(`/tcgplayer/${category}/${group}/prices`)).json();
        const rows = groupRows(results || []);
        const before = JSON.parse((await services.blobs.get(historyKey(group))) || 'null');
        await services.blobs.put(pricesKey(group), JSON.stringify({ asOf, rows }));
        await services.blobs.put(historyKey(group), JSON.stringify(addDay(before, rows, dayNumber(asOf))));
        processed += 1;
        failedInARow = 0;
        if (processed % SAVE_EVERY === 0) await save();
      } catch (err) {
        fail(`group ${group}`, err);
        failedInARow += 1;
        if (attempts < 2) retry.push([category, group, attempts + 1]);
      }
    }
    state.queue.push(...retry);
  }

  async function updateCardmarket() {
    // Two tries a day, counted before each one in case it doesn't live to tell.
    const tries = state.cardmarketTries?.day === today ? state.cardmarketTries.count : 0;
    if (state.cardmarketDay === today || tries >= 2) return;
    state.cardmarketTries = { day: today, count: tries + 1 };
    await save();
    try {
      const kept = await syncCardmarket(services, await cardmarketIds(services));
      state.cardmarketDay = today;
      log(`Cardmarket: ${kept} products`);
    } catch (err) {
      fail('Cardmarket', err);
    }
  }
}
