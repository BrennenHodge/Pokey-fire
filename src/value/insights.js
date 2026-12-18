// What a collection is made of: what moved, what it depends on, and what to do with each card.
import { worthGrading } from './grading';
import { cents, copies, dollars, price, usd } from './money';
import { bestWayToSell, SINGLE_MIN } from './sell';

const priced = (item) => price(item.price) != null;
const valueOf = (item) => cents((price(item.price) ?? 0) * copies(item));

/**
 * The biggest rises and falls since the last price update, by dollars across all copies.
 * Moves under `minDollars` are noise and left out. Prices the owner typed in have no previousPrice.
 */
export function movers(items, { limit = 5, minDollars = 0.5 } = {}) {
  const moves = items
    .filter((i) => priced(i) && price(i.previousPrice) != null)
    .map((item) => {
      const before = item.previousPrice;
      const each = cents(item.price - before);
      return { item, each, change: cents(each * copies(item)), percent: before ? Math.round((each / before) * 1000) / 10 : null };
    })
    .filter((m) => Math.abs(m.change) >= minDollars);
  return {
    gainers: moves.filter((m) => m.change > 0).sort((a, b) => b.change - a.change).slice(0, limit),
    losers: moves.filter((m) => m.change < 0).sort((a, b) => a.change - b.change).slice(0, limit),
  };
}

export const unpriced = (items) => items.filter((i) => copies(i) && !priced(i));

// From here up, a card in good shape may be worth a grading fee.
export const GRADE_MIN = 30;
// From here up, a card is worth listing and posting by itself.
export const SELL_MIN = 10;

/** What to do with one card: { action: 'grade'|'sell'|'keep'|'bulk'|'check', reason }. */
export function suggest(item) {
  if (item.needsCheck) return { action: 'check', reason: "Confirm it's the right card first." };
  if (!priced(item)) return { action: 'check', reason: 'No price yet. Look up recent sales.' };
  const each = item.price;
  if (each < SINGLE_MIN) return { action: 'bulk', reason: `Worth ${usd(each)}. Sell it in a bundle or as bulk.` };
  if (each >= GRADE_MIN && !item.grade && (item.condition || 'NM') === 'NM') {
    const { breakEven10 } = worthGrading({ raw: each });
    return { action: 'grade', reason: `If it's flawless, grading pays off when a PSA 10 sells for over ${dollars(breakEven10)}.` };
  }
  if (each >= SELL_MIN) {
    const { recommendation } = bestWayToSell({ price: each, quantity: copies(item), condition: item.condition, graded: Boolean(item.grade) });
    return { action: 'sell', reason: recommendation };
  }
  if (copies(item) > 1) return { action: 'keep', reason: 'Keep one and trade the extras.' };
  return { action: 'keep', reason: 'Costs more in fees and effort than it brings in.' };
}

/**
 * Sorts a pile of old cards into what to do with each: { grade, sell, keep, bulk, check },
 * each { items: [{ item, reason }], cards, value }, most valuable first.
 */
export function triage(items) {
  const groups = Object.fromEntries(['grade', 'sell', 'keep', 'bulk', 'check'].map((key) => [key, { items: [], cards: 0, value: 0 }]));
  for (const item of items) {
    if (!copies(item)) continue;
    const { action, reason } = suggest(item);
    const group = groups[action];
    group.items.push({ item, reason });
    group.cards += copies(item);
    group.value = cents(group.value + valueOf(item));
  }
  for (const group of Object.values(groups)) group.items.sort((a, b) => valueOf(b.item) - valueOf(a.item));
  return groups;
}
