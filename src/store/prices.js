// Keeping prices current, and the value of the collection over time.
import { quantityOf } from '../../shared/merge.js';
import { cardCount, totalValue } from '../collection';
import { isAlert } from './records';

const BATCH = 100;
const STALE_MS = 20 * 60 * 60 * 1000;
// How often, at most, the app asks by itself.
const RETRY_MS = 60_000;
const UNPRICED_MS = 60 * 60 * 1000;

export function createPrices({ engine, api, now, settings, collection }) {
  let running = null; // { all, result }
  let triedAt = -Infinity;
  const asked = new Map(); // a card without a price -> when we last asked for one

  const isDue = () => !(now() - Date.parse(settings.getSetting('lastRefresh')) < STALE_MS);

  const isNew = (r) => !isAlert(r) && r.fields.marketPrice == null && !(now() - asked.get(r.fields.cardId) < UNPRICED_MS);

  async function refresh(all, onProgress) {
    const wanted = [...engine.map('records').values()].filter((r) => r.fields.cardId && quantityOf(r) > 0 && (all || isNew(r)));
    const ids = [...new Set(wanted.map((r) => r.fields.cardId))];
    const priced = new Set(wanted.filter((r) => r.fields.marketPrice != null).map((r) => r.fields.cardId));
    const result = { updated: 0, failed: 0, total: ids.length };
    let lost = 0; // cards we have a price for, but the server doesn't
    for (let i = 0; i < ids.length; i += BATCH) {
      const batch = ids.slice(i, i + BATCH);
      const at = now();
      try {
        const { prices } = await api.prices(batch);
        await collection.applyPrices(prices, { at });
        for (const id of batch) asked.set(id, at);
        const got = batch.filter((id) => prices[id]).length;
        result.updated += got;
        lost += batch.filter((id) => priced.has(id) && !prices[id]).length;
        result.failed += batch.length - got;
      } catch (err) {
        result.failed += batch.length;
        result.error = err.message;
      }
      onProgress?.({ done: Math.min(i + BATCH, ids.length), total: ids.length });
    }
    // Right after the server is set up it hasn't got most prices yet, and those are worth another try soon.
    if (all && result.updated && lost <= priced.size * 0.1) await settings.setSetting('lastRefresh', new Date(now()).toISOString());
    return result;
  }

  return {
    isDue,
    /**
     * One refresh at a time: asking again joins the one that's running. With force: false, while prices
     * are fresh, only cards that don't have one yet are looked up.
     */
    async refreshPrices({ onProgress, force = true } = {}) {
      const all = force || isDue();
      if (!force && !running && now() - triedAt < RETRY_MS) return { updated: 0, failed: 0, total: 0 };
      if (all && running && !running.all) await running.result;
      if (!running) {
        triedAt = now();
        const result = refresh(all, onProgress).finally(() => {
          running = null;
        });
        running = { all, result };
      }
      return running.result;
    },
  };
}

const twoDigits = (n) => String(n).padStart(2, '0');

/** The date where the person is, as YYYY-MM-DD. */
function localDate(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${twoDigits(d.getMonth() + 1)}-${twoDigits(d.getDate())}`;
}

/** Notes what the collection is worth today. */
export async function recordValue({ engine, now, items }) {
  // An unread collection looks like an empty one, and that must not go down as a day worth $0.
  if (!engine.trusted()) return;
  const point = { date: localDate(now()), total: Math.round(totalValue(items) * 100) / 100, cards: cardCount(items) };
  const last = engine.map('meta').get('history')?.value.at(-1);
  if (!last && !point.cards) return;
  if (last?.date === point.date && last.total === point.total && last.cards === point.cards) return;
  await engine.mutate([['meta', 'history']], (tx) => {
    const days = (tx.get('meta', 'history')?.value || []).filter((p) => p.date !== point.date);
    tx.put('meta', 'history', { value: [...days, point].sort((a, b) => (a.date < b.date ? -1 : 1)) });
  });
}
