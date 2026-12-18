// What each way of selling costs. Fees change often: when one does, update the channel, its
// lastVerified date and FEES_VERSION together. `verified` says where the numbers came from:
//   official  the company's own page, read directly or quoted by a search engine
//   reported  other sites only; the company's page couldn't be read
//   estimate  no fee schedule exists (shops, shows, private sales), so it's a range of typical offers
import { cents } from './money';

export const FEES_VERSION = '2026-12-06';

// Marketplaces charge some fees on the buyer's total, sales tax included. 8% is a typical US rate.
const SALES_TAX = 0.08;

// `sale` is the share of the market price the card is expected to sell for.
// `fees[].bands` are [up to this price per copy, rate] steps; `cap` is the most one copy can be charged.
export const CHANNELS = [
  {
    id: 'ebay',
    name: 'eBay',
    kind: 'marketplace',
    region: 'US',
    sale: { low: 1, high: 1 },
    fees: [
      { label: 'eBay fee (13.25%)', bands: [[7500, 0.1325], [Infinity, 0.0235]], onTax: true },
      { label: 'Per-order fee', perOrder: [[10, 0.3], [Infinity, 0.4]] },
    ],
    shipping: 'seller',
    effort: 'medium',
    speed: 'A few days to two weeks',
    why: 'The most buyers, and the best place for older, graded or unusual cards.',
    notes: ['eBay takes its fee on the total the buyer pays, sales tax included.'],
    lastVerified: '2026-12-06',
    sourceUrl: 'https://www.ebay.com/help/selling/fees-credits-invoices/selling-fees?id=4822',
    verified: 'official',
  },
  {
    id: 'tcgplayer',
    name: 'TCGplayer',
    kind: 'marketplace',
    region: 'US',
    accepts: 'raw',
    sale: { low: 1, high: 1 },
    fees: [
      { label: 'TCGplayer fee (10.75%)', bands: [[Infinity, 0.1075]], cap: 75 },
      { label: 'Payment fee (2.5% + $0.30)', bands: [[Infinity, 0.025]], onTax: true, perOrder: [[Infinity, 0.3]] },
    ],
    shipping: 'seller',
    effort: 'medium',
    speed: 'A few days to two weeks',
    why: 'Buyers search for the exact card, so there are no photos to take.',
    notes: ['The 10.75% rate is for regular (level 1 to 4) sellers.'],
    lastVerified: '2026-12-06',
    sourceUrl: 'https://help.tcgplayer.com/hc/en-us/articles/201357836-Fees',
    verified: 'official',
  },
  {
    id: 'whatnot',
    name: 'Whatnot',
    kind: 'auction',
    region: 'US',
    minTotal: 5,
    sale: { low: 0.75, high: 1 },
    fees: [
      { label: 'Whatnot fee (8%)', bands: [[1500, 0.08], [Infinity, 0]] },
      { label: 'Payment fee (2.9% + $0.30)', bands: [[Infinity, 0.029]], onTax: true, perOrder: [[Infinity, 0.3]] },
    ],
    shipping: 'buyer',
    effort: 'high',
    speed: 'The same day, once you are approved to sell',
    why: 'Good for selling many cards in one evening.',
    notes: ['You sell on live video.', 'Auctions can end below the market price.', 'No fee above $1,500 is a limited-time offer.'],
    lastVerified: '2026-12-06',
    sourceUrl: 'https://help.whatnot.com/hc/en-us/articles/4847069165965-Whatnot-s-Selling-and-Processing-Fees',
    verified: 'official',
  },
  {
    id: 'cardmarket',
    name: 'Cardmarket',
    kind: 'marketplace',
    region: 'EU',
    accepts: 'raw',
    sale: { low: 1, high: 1 },
    fees: [
      { label: 'Cardmarket fee (5%)', bands: [[Infinity, 0.05]] },
      { label: 'Trustee fee (1%)', bands: [[Infinity, 0.01]] },
    ],
    shipping: 'buyer',
    effort: 'medium',
    speed: 'A few days to two weeks',
    why: 'The biggest card marketplace in Europe, with low fees.',
    notes: ['For sellers in Europe.', 'These fees come from other sites; check Cardmarket before you list.'],
    lastVerified: '2026-12-06',
    sourceUrl: 'https://calcmatic.pages.dev/calculators/ecommerce/cardmarket-profit',
    verified: 'reported',
  },
  {
    id: 'local',
    name: 'Local or Facebook sale',
    kind: 'local',
    minTotal: 10,
    sale: { low: 0.75, high: 0.9 },
    fees: [],
    shipping: 'none',
    effort: 'medium',
    speed: 'A few days',
    why: 'No fees and no postage, but buyers expect a discount.',
    notes: ['Meet somewhere public.'],
    lastVerified: '2026-12-06',
    sourceUrl: 'https://www.pokemonpricetracker.com/blog/posts/selling-pokemon-cards-in-2026-best-platforms-pricing',
    verified: 'estimate',
  },
  {
    id: 'shop-cash',
    name: 'Card shop, cash',
    kind: 'local',
    minPrice: 2,
    sale: { low: 0.5, high: 0.65 },
    fees: [],
    shipping: 'none',
    effort: 'low',
    speed: 'The same day',
    why: 'The quickest way to get paid, at the lowest price.',
    notes: ['Shops pay less for cards they already have plenty of.'],
    lastVerified: '2026-12-06',
    sourceUrl: 'https://empire-games.com/pages/buylist-policy',
    verified: 'estimate',
  },
  {
    id: 'shop-credit',
    name: 'Card shop, store credit',
    kind: 'local',
    payout: 'credit',
    minPrice: 2,
    sale: { low: 0.6, high: 0.8 },
    fees: [],
    shipping: 'none',
    effort: 'low',
    speed: 'The same day',
    why: 'Pays more than cash if you want other cards anyway.',
    notes: ['Credit can only be spent in that shop.'],
    lastVerified: '2026-12-06',
    sourceUrl: 'https://empire-games.com/pages/buylist-policy',
    verified: 'estimate',
  },
  {
    id: 'show-vendor',
    name: 'Card show vendor',
    kind: 'local',
    minPrice: 5,
    sale: { low: 0.7, high: 0.85 },
    fees: [],
    shipping: 'none',
    effort: 'medium',
    speed: 'The day of the show',
    why: 'Vendors compete for good cards, so they often pay more than shops.',
    notes: ['Ask two or three tables before you accept an offer.'],
    lastVerified: '2026-12-06',
    sourceUrl: 'https://cardcodex.com/blog/pokemon-card-trade-80-percent-value-explained/',
    verified: 'estimate',
  },
  {
    id: 'fanatics-collect',
    name: 'Fanatics Collect',
    kind: 'marketplace',
    region: 'US',
    accepts: 'graded',
    minPrice: 250,
    sale: { low: 1, high: 1 },
    fees: [{ label: 'Fanatics fee (6%)', bands: [[Infinity, 0.06]] }],
    shipping: 'seller',
    effort: 'low',
    speed: 'A few weeks',
    why: 'You send the card once, then they store it, list it and post it.',
    notes: ['The fee is 12% if you ask for 20% or more above market.'],
    lastVerified: '2026-12-06',
    sourceUrl: 'https://support.fanaticscollect.com/en_us/buy-now-fees-ry33QCXaxe.md',
    verified: 'official',
  },
  {
    id: 'psa-vault',
    name: 'PSA Vault on eBay',
    kind: 'auction',
    region: 'US',
    accepts: 'graded',
    minPrice: 250,
    sale: { low: 0.9, high: 1 },
    fees: [{ label: 'PSA selling fee', rateByPrice: [[99.99, 0.16], [999.99, 0.13], [5000, 0.1], [Infinity, 0.07]] }],
    shipping: 'seller',
    effort: 'low',
    speed: 'A few weeks',
    why: 'PSA lists and posts the card on eBay for one fee.',
    notes: ['These fees come from other sites; check PSA before you send a card.'],
    lastVerified: '2026-12-06',
    sourceUrl: 'https://pregradecards.com/blog/psa-vault-explained-2026',
    verified: 'reported',
  },
];

export const channelById = (id) => CHANNELS.find((c) => c.id === id) || null;

// US postage, checked 2026-12-06.
// Envelope: https://www.ebay.com/help/selling/shipping-items/setting-shipping-options/ebay-standard-envelope?id=5308
//   (tracked; up to $20 a card and $50 an order, 24 ungraded cards, no slabs).
// Parcel: a 4 oz USPS Ground Advantage label was $5.50 to $6.36 in April 2026, plus $0.40 for the holidays.
// Envelopes and sleeves, insurance and signature are round estimates.
const POSTAGE = {
  envelope: [[2, 0.82], [12, 1.11], [24, 1.4]], // [up to this many cards, price]
  envelopeMaxEach: 20,
  envelopeMaxOrder: 50,
  envelopeSupplies: 0.3,
  parcel: 6.5,
  insuredUpTo: 100,
  insurancePerExtra100: 1.25,
  signatureFrom: 750,
  signature: 4,
};

/** What it costs to post `quantity` copies worth `each`, and how to send them. */
export function postage({ each, quantity = 1, graded = false }) {
  const p = POSTAGE;
  const total = each * quantity;
  const envelope = p.envelope.find(([max]) => quantity <= max);
  if (!graded && envelope && each <= p.envelopeMaxEach && total <= p.envelopeMaxOrder) {
    return { amount: cents(envelope[1] + p.envelopeSupplies), method: 'envelope' };
  }
  let amount = p.parcel;
  let method = 'tracked';
  if (total > p.insuredUpTo) {
    amount += Math.ceil((total - p.insuredUpTo) / 100) * p.insurancePerExtra100;
    method = 'insured';
  }
  if (total >= p.signatureFrom) {
    amount += p.signature;
    method = 'signed';
  }
  return { amount: cents(amount), method };
}

const stepFor = (steps, value) => steps.find(([upTo]) => value <= upTo)[1];

function feeAmount(fee, each, quantity) {
  const base = fee.onTax ? each * (1 + SALES_TAX) : each;
  let perCopy = fee.rateByPrice ? base * stepFor(fee.rateByPrice, base) : 0;
  let from = 0;
  for (const [upTo, rate] of fee.bands || []) {
    perCopy += Math.max(0, Math.min(base, upTo) - from) * rate;
    from = upTo;
  }
  if (fee.cap != null) perCopy = Math.min(perCopy, fee.cap);
  return cents(perCopy * quantity + (fee.perOrder ? stepFor(fee.perOrder, each * quantity) : 0));
}

/** One order through a channel, at a sale price per copy: what's charged and what's left. */
export function settle(channel, { each, quantity = 1, graded = false }) {
  const gross = cents(each * quantity);
  const fees = channel.fees.map((f) => ({ label: f.label, amount: feeAmount(f, each, quantity) }));
  const post = channel.shipping === 'seller' ? postage({ each, quantity, graded }) : { amount: 0, method: null };
  const net = cents(gross - post.amount - fees.reduce((sum, f) => sum + f.amount, 0));
  return { gross, fees, shipping: post.amount, method: post.method, net };
}
