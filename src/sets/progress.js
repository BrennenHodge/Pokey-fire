// What's left of a set, and about what it would cost.
import { isNumbered, setProgress } from '../value/sets';

// One source only, so the total never mixes TCGplayer with another market.
function cheapest(variants) {
  let best = null;
  for (const v of variants || []) if (v.source === 'tcgplayer' && v.price != null && (!best || v.price < best.price)) best = v;
  return best;
}

/**
 * The cheapest way to get `cards`: { total, priced, unpriced, waiting, asOf }. `waiting` counts cards
 * not looked up yet, and asOf is the oldest of the prices used. `prices` is the Map from usePrices.
 */
export function costOf(cards, prices) {
  let cents = 0;
  let priced = 0;
  let waiting = 0;
  let asOf = null;
  for (const { id } of cards) {
    if (!prices.has(id)) {
      waiting += 1;
      continue;
    }
    const best = cheapest(prices.get(id));
    if (!best) continue;
    priced += 1;
    cents += Math.round(best.price * 100);
    if (best.asOf && (!asOf || best.asOf < asOf)) asOf = best.asOf;
  }
  return { total: cents / 100, priced, unpriced: cards.length - priced - waiting, waiting, asOf };
}

/**
 * The set page's progress lines: [{ key, label, owned, total, percent, complete, cost }]. A line that
 * would only repeat the one above is left out, and so is the master set when its size isn't known.
 */
export function progressLines(set, items, cards, prices) {
  const { numbered, all, master } = setProgress(set, items);
  const owned = new Set(items.map((i) => i.cardId));
  const missing = cards.filter((card) => !owned.has(card.id));
  const secret = numbered.total !== all.total;
  const lines = [
    { key: 'numbered', label: secret ? 'Numbered cards' : 'Cards', ...numbered, cost: costOf(secret ? missing.filter((card) => isNumbered(set, card.number)) : missing, prices) },
    secret && { key: 'all', label: 'With secret rares', ...all, cost: costOf(missing, prices) },
    master && master.total !== all.total && { key: 'master', label: 'Every printing', ...master, cost: null },
  ];
  return lines.filter(Boolean);
}
