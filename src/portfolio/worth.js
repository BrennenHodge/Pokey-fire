// How prices and changes in value are put into words, the same way everywhere.
import { conditionOf } from '../value/condition';
import { money, worthText } from '../theme';

/** True when the figure is the owner's own, not a market price. */
export const isOwnValue = (item) => item.priceSource === 'manual' && item.price != null;

/** "$12.30", "About $12.30" for an estimate, "No price". `amount` is all copies' worth; by default one copy's. */
export function priceLabel(item, amount = item.price) {
  return item.price == null ? 'No price' : worthText(amount, item.priceEstimate);
}

/** The grade, or the condition when it isn't Near Mint. */
export function stateLabel(item) {
  if (item.grade) return `${item.grade.company} ${item.grade.value}`;
  return item.condition && item.condition !== 'NM' ? conditionOf(item.condition).label : null;
}

/** One line under a card's name in a grid: what the picture doesn't say. */
export const gridNote = (item) => (isOwnValue(item) ? 'Your value' : item.variantLabel || item.setName || '');

const minus = '−';
export const signedMoney = (amount) => `${amount < 0 ? minus : '+'}${money(Math.abs(amount))}`;

/** What price changes did to a total: { amount, percent } or null when nothing moved. */
export function movement(total, change) {
  if (!(Math.abs(change) >= 0.005)) return null;
  const before = total - change;
  return { amount: change, percent: before > 0 ? Math.round((change / before) * 1000) / 10 : null };
}

/** What to tell the owner after refreshPrices(). */
export function refreshMessage({ updated, failed, total, error }) {
  if (!total) return { text: 'None of your cards have a market price to update.', tone: 'info' };
  if (!updated) return error ? { text: `Prices weren’t updated. ${error}`, tone: 'bad', retry: true } : { text: 'No newer prices were found.', tone: 'info' };
  if (failed) return { text: `Prices updated, except for ${failed.toLocaleString('en-US')} ${failed === 1 ? 'card' : 'cards'}.`, tone: 'info', retry: Boolean(error) };
  return { text: 'Prices updated', tone: 'info' };
}

/** "Prices updated today" */
export function freshness(when) {
  return when ? `Prices updated ${/^[A-Z]/.test(when) ? `on ${when}` : when}` : null;
}
