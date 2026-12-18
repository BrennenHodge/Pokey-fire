// Is a card worth sending to be graded? Prices and waiting times change often, so only tiers that
// were open on lastVerified are listed. We never guess a grade from a photo.
import { channelById, settle } from './fees';
import { cents, dollars, price } from './money';

// maxValue is the most a card may be worth once graded. Worth more, and the grader bills the next tier up.
// `verified` means the same as in fees.js.
export const GRADERS = [
  {
    id: 'PSA',
    name: 'PSA',
    lastVerified: '2026-12-06',
    sourceUrl: 'https://gradingtimes.com/guides/psa-grading-prices',
    verified: 'reported',
    notes: 'Some cheaper tiers are paused.',
    tiers: [
      { id: 'psa-bulk', name: 'Bulk', price: 31.99, maxValue: 500, turnaround: '90 to 110 business days', minCards: 15, members: true },
      { id: 'psa-value', name: 'Value', price: 39.99, maxValue: 500, turnaround: '75 to 85 business days' },
      { id: 'psa-standard', name: 'Standard', price: 59.99, maxValue: 1000, turnaround: '60 to 70 business days' },
      { id: 'psa-priority', name: 'Priority', price: 79.99, maxValue: 1500, turnaround: '40 to 60 business days' },
      { id: 'psa-express', name: 'Express', price: 199, maxValue: 2500, turnaround: '20 to 30 business days' },
      { id: 'psa-super-express', name: 'Super Express', price: 349, maxValue: 5000, turnaround: '10 to 15 business days' },
      { id: 'psa-premier', name: 'Premier', price: 599, maxValue: 10000, turnaround: '7 to 10 business days' },
    ],
  },
  {
    id: 'BGS',
    name: 'Beckett (BGS)',
    lastVerified: '2026-12-06',
    sourceUrl: 'https://pregradecards.com/grading-cost-calculator',
    verified: 'reported',
    notes: 'Cheaper tiers have opened and closed this year. Check Beckett before you send a card.',
    tiers: [{ id: 'bgs-express', name: 'Express', price: 79.95, maxValue: null, turnaround: '15 business days' }],
  },
  {
    id: 'CGC',
    name: 'CGC',
    lastVerified: '2026-12-06',
    sourceUrl: 'https://www.cgccards.com/submit/services-fees/',
    verified: 'official',
    notes: null,
    tiers: [
      { id: 'cgc-bulk', name: 'Bulk', price: 17, maxValue: 500, turnaround: '150 working days', minCards: 25 },
      { id: 'cgc-economy', name: 'Economy', price: 20, maxValue: 1000, turnaround: '90 working days' },
      { id: 'cgc-standard', name: 'Standard', price: 55, maxValue: 3000, turnaround: '10 working days' },
      { id: 'cgc-express', name: 'Express', price: 100, maxValue: 10000, turnaround: '5 working days' },
    ],
  },
  {
    id: 'SGC',
    name: 'SGC',
    lastVerified: '2026-12-06',
    sourceUrl: 'https://pregradecards.com/grading-cost-calculator',
    verified: 'reported',
    notes: null,
    tiers: [
      { id: 'sgc-standard', name: 'Standard', price: 50, maxValue: 1500, turnaround: '40+ business days' },
      { id: 'sgc-standard-3500', name: 'Standard, higher value', price: 85, maxValue: 3500, turnaround: '40+ business days' },
      { id: 'sgc-expedited', name: 'Expedited', price: 250, maxValue: 7500, turnaround: '2 to 3 business days' },
    ],
  },
  {
    id: 'TAG',
    name: 'TAG',
    lastVerified: '2026-12-06',
    sourceUrl: 'https://pregradecards.com/grading-cost-calculator', // help.taggrading.com confirms all but the two cheapest prices
    verified: 'reported',
    notes: null,
    tiers: [
      { id: 'tag-value', name: 'Value', price: 29.95, maxValue: 250, turnaround: '90 business days', minCards: 10 },
      { id: 'tag-base', name: 'Base', price: 39.95, maxValue: 500, turnaround: '60 business days', minCards: 5 },
      { id: 'tag-standard', name: 'Standard', price: 59.95, maxValue: 1000, turnaround: '45 business days' },
      { id: 'tag-priority', name: 'Priority', price: 79.95, maxValue: 1500, turnaround: '30 business days' },
      { id: 'tag-express', name: 'Express', price: 149.95, maxValue: 2500, turnaround: '10 business days' },
      { id: 'tag-premier', name: 'Premier', price: 299.95, maxValue: 5000, turnaround: '3 to 5 business days' },
    ],
  },
];

// Insured postage both ways for one small box, shared between the cards in it. An estimate.
const POSTAGE_BOTH_WAYS = 40;
const CARDS_IN_BOX = 5;

// A "yes" has to clear the larger of these, because grades and prices are never certain.
const SAFE_GAIN = { dollars: 15, shareOfCost: 0.25 };

const TIERS = GRADERS.flatMap((g) => g.tiers.map((t) => ({ ...t, grader: g.id })));
export const tierById = (id) => TIERS.find((t) => t.id === id) || null;

const covers = (tier, value) => tier.maxValue == null || value <= tier.maxValue;

// The tier for a card that comes back worth `value`: the one asked for, or the next one up that covers it.
function tierFor(value, wanted) {
  const choices = wanted ? TIERS.filter((t) => t.grader === wanted.grader && t.price >= wanted.price) : TIERS.filter((t) => t.grader === 'PSA' && !t.members);
  return choices.find((t) => covers(t, value)) || choices[choices.length - 1];
}

const costOf = (tier) => cents(tier.price + POSTAGE_BOTH_WAYS / Math.max(CARDS_IN_BOX, tier.minCards || 0));

// What selling one card leaves. Never below zero: you'd keep the card instead.
const netFrom = (channel, each, graded) => Math.max(0, settle(channel, { each, graded }).net);

// The lowest whole-dollar sale price that leaves at least `target` for a graded card.
function salePriceFor(channel, target) {
  let low = 0;
  let high = 1;
  while (netFrom(channel, high, true) < target) high *= 2;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (netFrom(channel, mid, true) >= target) high = mid;
    else low = mid;
  }
  return high;
}

/**
 * Compare selling a card as it is with grading it first.
 *   raw          what it sells for ungraded
 *   psa10, psa9  what it sells for graded, null when unknown
 *   gemRate      the chance of a 10 (0 to 1), null when unknown
 *   tier         a tier id; by default the cheapest open PSA tier that covers the card
 *   sellVia      a channel id from fees.js; eBay by default, and for channels that don't take graded cards
 * verdict is null when graded prices are unknown: only the break-even price can be worked out.
 * expectedValue is how much better off you'd be than selling it ungraded; null without a gemRate.
 */
export function worthGrading({ raw, psa10 = null, psa9 = null, gemRate = null, tier = null, sellVia = 'ebay' }) {
  const rawPrice = price(raw);
  if (rawPrice == null) return { cost: null, breakEven10: null, expectedValue: null, verdict: null, tier: null, why: 'Add a price for the ungraded card first.' };

  const asked = channelById(sellVia);
  const channel = asked && asked.accepts !== 'raw' ? asked : channelById('ebay');
  const wanted = tierById(tier);
  const ten = price(psa10);
  const ungraded = netFrom(channel, rawPrice, false);

  let used;
  let cost;
  let breakEven10 = ten ?? rawPrice;
  do {
    // A dearer tier raises the break-even price, which may itself need the next tier up.
    used = tierFor(ten ?? breakEven10, wanted);
    cost = costOf(used);
    breakEven10 = salePriceFor(channel, ungraded + cost);
  } while (ten == null && tierFor(breakEven10, wanted).price > used.price);

  const result = { cost, breakEven10, expectedValue: null, verdict: null, tier: used };
  if (ten == null) {
    return { ...result, why: `Worth grading only if a ${used.grader} 10 sells for more than ${dollars(breakEven10)}. Grading costs about ${dollars(cost)}.` };
  }

  // The grader bills for what the card turns out to be worth, so a 9 can cost less to grade than a 10.
  const gain = (sale) => netFrom(channel, sale, true) - costOf(tierFor(sale, wanted)) - ungraded;
  const gain10 = gain(ten);
  const gain9 = gain(price(psa9) ?? rawPrice); // with no price for a 9, assume it sells like an ungraded card
  const safe = Math.max(SAFE_GAIN.dollars, SAFE_GAIN.shareOfCost * cost);

  if (gain10 < safe) {
    const why = gain10 > 0 ? `Even a 10 would gain you only about ${dollars(gain10)}.` : 'Even a 10 would leave you with less than selling it ungraded.';
    return { ...result, verdict: 'no', why };
  }
  if (gemRate == null) {
    if (gain9 >= safe) return { ...result, verdict: 'yes', why: `Even a 9 would leave you about ${dollars(gain9)} better off.` };
    if (gain9 >= 0) return { ...result, verdict: 'maybe', why: `A 9 would about break even. A 10 would gain you about ${dollars(gain10)}.` };
    const needed = Math.ceil((100 * -gain9) / (gain10 - gain9));
    return { ...result, verdict: 'maybe', why: `You'd need about a ${needed}% chance of a 10 to break even.` };
  }
  const chance = Math.min(1, Math.max(0, gemRate));
  const expectedValue = cents(chance * gain10 + (1 - chance) * gain9);
  const verdict = expectedValue >= safe ? 'yes' : expectedValue > 0 ? 'maybe' : 'no';
  return { ...result, expectedValue, verdict, why: `On average you'd end up about ${dollars(expectedValue)} ${expectedValue > 0 ? 'better' : 'worse'} off than selling it ungraded.` };
}
