// Card condition, and what one copy counts for in totals.
import { cents, price } from './money';

// Our prices are for Near Mint cards, so anything else is an estimate. Published scales vary
// (read 2026-12-06): LP 70 to 90%, MP 40 to 70%, HP 20 to 50%, damaged up to 30% of Near Mint.
//   https://empire-games.com/pages/buylist-policy   https://www.trollandtoad.com/pages/buylist-submission-instructions
//   https://scanpokemon.com/guides/pokemon-card-conditions   https://pokemoncardscanner.app/condition-guide
// These sit in the lower half, so a collection isn't overvalued.
export const CONDITIONS = [
  { key: 'NM', label: 'Near Mint', hint: 'Looks new, or close to it', multiplier: 1, estimate: false },
  { key: 'LP', label: 'Lightly Played', hint: 'Small scratches or whitened edges', multiplier: 0.75, estimate: true },
  { key: 'MP', label: 'Moderately Played', hint: 'Clear wear, scratches or whitening', multiplier: 0.5, estimate: true },
  { key: 'HP', label: 'Heavily Played', hint: 'Heavy wear all over', multiplier: 0.3, estimate: true },
  { key: 'DMG', label: 'Damaged', hint: 'Bent, torn, creased, wet or written on', multiplier: 0.15, estimate: true },
];

export const conditionOf = (key) => CONDITIONS.find((c) => c.key === key) || CONDITIONS[0];

/**
 * What one copy is worth and where that comes from: { price, estimate, basis }.
 * The owner's own price wins. A graded card then uses its graded value (`gradedPrice`), or, with none,
 * the ungraded market price flagged as an estimate. Anything else is market price x condition.
 */
export function priceOf(item) {
  const manual = price(item.manualPrice);
  if (manual != null) return { price: cents(manual), estimate: false, basis: 'manual' };
  const graded = item.grade ? price(item.gradedPrice) : null;
  if (graded != null) return { price: cents(graded), estimate: false, basis: 'graded' };
  const market = price(item.marketPrice);
  if (market == null) return { price: null, estimate: false, basis: null };
  if (item.grade) return { price: cents(market), estimate: true, basis: 'ungraded' };
  const condition = conditionOf(item.condition);
  return { price: cents(market * condition.multiplier), estimate: condition.estimate || Boolean(item.priceEstimate), basis: 'market' };
}
