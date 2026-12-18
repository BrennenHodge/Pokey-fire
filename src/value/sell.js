// "Where should I sell this?" Works out what's left in your pocket, then weighs it against the work.
import { CHANNELS, settle } from './fees';
import { cents, dollars, price as validPrice, usd } from './money';

/** Below this, a card isn't worth selling by itself. */
export const SINGLE_MIN = 2;

// What the hassle is worth in dollars: an option has to beat an easier one by the difference.
const EFFORT_COST = { low: 0, medium: 3, high: 12 };
// Credit only buys more cards, so it counts for less than cash.
const CREDIT_WORTH = 0.8;

const middle = (n) => (typeof n === 'number' ? n : (n.low + n.high) / 2);
const lowest = (n) => (typeof n === 'number' ? n : n.low);
const score = (o) => middle(o.net) * (o.payout === 'credit' ? CREDIT_WORTH : 1) - EFFORT_COST[o.effort];

const POSTING = {
  tracked: 'Use tracked postage.',
  insured: 'Use tracked and insured postage.',
  signed: 'Use tracked, insured postage with a signature.',
};

// [how to say "sell it ...", how to say "get more ..."]
const WHERE = {
  ebay: ['on eBay', 'on eBay'],
  tcgplayer: ['on TCGplayer', 'on TCGplayer'],
  whatnot: ['on Whatnot', 'on Whatnot'],
  cardmarket: ['on Cardmarket', 'on Cardmarket'],
  local: ['locally or on Facebook', 'locally or on Facebook'],
  'shop-cash': ['to a card shop', 'from a card shop'],
  'show-vendor': ['to a card show vendor', 'from a card show vendor'],
  'fanatics-collect': ['on Fanatics Collect', 'on Fanatics Collect'],
  'psa-vault': ['through PSA Vault', 'through PSA Vault'],
};

function suits(channel, { each, quantity, graded, region }) {
  if (channel.region && channel.region !== region) return false;
  if (channel.accepts === 'raw' && graded) return false;
  if (channel.accepts === 'graded' && !graded) return false;
  return each >= (channel.minPrice ?? 0) && each * quantity >= (channel.minTotal ?? 0);
}

function quote(channel, { each, quantity, graded, worn }) {
  const at = (share) => settle(channel, { each: each * share, quantity, graded });
  const low = at(channel.sale.low);
  const high = at(channel.sale.high);
  const mid = at(middle(channel.sale));
  const range = low.gross !== high.gross;
  const notes = [...channel.notes];
  if (POSTING[mid.method]) notes.push(POSTING[mid.method]);
  if (worn && channel.kind !== 'local') notes.push('Show the wear clearly.');
  if (worn && channel.id.startsWith('shop')) notes.push('Many shops turn down worn cards.');
  return {
    id: channel.id,
    name: channel.name,
    payout: channel.payout || 'cash',
    net: range ? { low: low.net, high: high.net } : low.net,
    gross: range ? { low: low.gross, high: high.gross } : low.gross,
    fees: mid.fees, // for a range, the fees at the middle of it
    shipping: mid.shipping,
    effort: channel.effort,
    speed: channel.speed,
    why: channel.why,
    notes,
    estimate: channel.verified !== 'official',
    lastVerified: channel.lastVerified,
    sourceUrl: channel.sourceUrl,
  };
}

const amountText = (net) => (typeof net === 'number' ? usd(net) : `${usd(net.low)} to ${usd(net.high)}`);

function recommend(options, { each, quantity }) {
  if (each < SINGLE_MIN) {
    const recommendation =
      quantity > 1
        ? 'Sell these as one bundle with other cards. Posting them one by one would eat up the price.'
        : 'Not worth selling by itself. Bundle it with other cards, trade it, or add it to your bulk.';
    return { best: null, recommendation };
  }
  const cash = options.filter((o) => o.payout === 'cash');
  const best = cash[0];
  if (!best) return { best: null, recommendation: 'Fees and postage would eat up the price. Bundle it with other cards or trade it.' };
  const top = cash.reduce((a, b) => (middle(b.net) > middle(a.net) ? b : a));
  const extra = middle(top.net) - middle(best.net);
  const compare = extra >= 1 ? ` You might get ${dollars(extra)} more ${WHERE[top.id][1]}, but it's more work.` : '';
  const what = quantity > 1 ? 'these' : 'it';
  // A few dollars isn't worth a special trip.
  const advice = best.id === 'shop-cash' ? `Next time you're at a card shop, sell ${what} there` : `Sell ${what} ${WHERE[best.id][0]}`;
  return { best: best.id, recommendation: `${advice} and keep about ${amountText(best.net)}.${compare}` };
}

/**
 * Every sensible way to sell, best first, plus one sentence of advice:
 * { options, best: option id | null, recommendation }.
 * `price` is what one copy is worth as it stands (Item.price, condition already counted in), so
 * `condition` only changes the notes. Anything that could leave you with nothing is left out.
 */
export function bestWayToSell({ price, quantity = 1, condition = 'NM', graded = false, region = 'US' }) {
  const each = validPrice(price);
  if (!each) return { options: [], best: null, recommendation: 'Add a price to see where to sell this card.' };
  const sale = {
    each: cents(each),
    quantity: Math.max(1, Math.floor(quantity) || 1),
    graded: Boolean(graded),
    worn: !graded && ['MP', 'HP', 'DMG'].includes(condition),
    region,
  };
  const options = CHANNELS.filter((c) => suits(c, sale))
    .map((c) => quote(c, sale))
    .filter((o) => lowest(o.net) > 0)
    .sort((a, b) => score(b) - score(a));
  return { options, ...recommend(options, sale) };
}
