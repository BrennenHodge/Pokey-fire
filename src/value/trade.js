// Quick sums for a card show or a trade. A "stack" is any list of { price, quantity }.
import { cents, copies, price, usd } from './money';

export function stackTotal(stack) {
  const result = { total: 0, cards: 0, unpriced: 0 };
  for (const line of stack) {
    const count = copies(line);
    const each = price(line.price);
    result.cards += count;
    if (each == null) result.unpriced += count;
    else result.total += each * count;
  }
  return { ...result, total: cents(result.total) };
}

// Shops usually offer the first two, show vendors the rest.
export const OFFER_PERCENTS = [50, 60, 70, 80, 90];

/** What to offer (or expect) for a stack at each percentage of its market value. */
export const buyOffers = (total, percents = OFFER_PERCENTS) => percents.map((percent) => ({ percent, amount: cents((total * percent) / 100) }));

/** The percentage of market value an offer really is, or null when the stack has no value. */
export const offerPercent = (total, offer) => (total > 0 ? Math.round((offer / total) * 100) : null);

// A difference this small isn't worth haggling over.
const FAIR = { dollars: 1, share: 0.03 };

/**
 * Is a trade fair? `yours` and `theirs` are stacks; each side can be valued at a percentage of market.
 * { yours, theirs, difference (theirs minus yours), even, cashFrom: 'you'|'them'|null, cash, text }
 */
export function tradeBalance(yours, theirs, { yourPercent = 100, theirPercent = 100 } = {}) {
  const side = (stack, percent) => {
    const sum = stackTotal(stack);
    return { ...sum, value: cents((sum.total * percent) / 100) };
  };
  const a = side(yours, yourPercent);
  const b = side(theirs, theirPercent);
  const difference = cents(b.value - a.value);
  const gap = Math.abs(difference);
  const even = gap <= Math.max(FAIR.dollars, FAIR.share * Math.max(a.value, b.value));
  const cashFrom = even ? null : difference > 0 ? 'you' : 'them';
  const missing = a.unpriced + b.unpriced;
  let text = even ? 'This is a fair trade.' : cashFrom === 'you' ? `Add ${usd(gap)} to make it even.` : `Ask for ${usd(gap)} to make it even.`;
  if (missing) text += ` ${missing} ${missing === 1 ? 'card has' : 'cards have'} no price and ${missing === 1 ? "isn't" : "aren't"} counted.`;
  return { yours: a, theirs: b, difference, even, cashFrom, cash: even ? 0 : gap, text };
}
