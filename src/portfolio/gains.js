import { cardCount, totalValue } from '../collection';

/** What the cards with a known cost and a price were bought for and are worth: { cards, paid, value }, or null. */
export function gains(items) {
  const known = items.filter((i) => i.paid != null && i.price != null);
  if (!known.length) return null;
  return { cards: cardCount(known), paid: totalValue(known.map((i) => ({ price: i.paid, quantity: i.quantity }))), value: totalValue(known) };
}
