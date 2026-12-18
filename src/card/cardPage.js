// What the card page shows, worked out without React so it can be tested.
import { defaultVariant, findVariant } from '../../shared/variants.js';
import { hiRes } from '../portfolio';
import { money } from '../theme';

/** "Dec 6", with the year when it isn't this one. A plain date means that day here, not midnight UTC. */
export function dayText(value, now = new Date()) {
  if (value == null || value === '') return null;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);
  if (Number.isNaN(d.getTime())) return null;
  const year = d.getFullYear() === now.getFullYear() ? undefined : 'numeric';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year });
}

const flat = (x) => ({
  name: x.name,
  number: x.number,
  rarity: x.rarity,
  lang: x.lang,
  setId: x.set?.id ?? x.setId,
  setName: x.set?.name ?? x.setName,
  setTotal: x.set?.total ?? x.setTotal,
  picture: hiRes(x.image),
  preview: x.imageSmall ?? x.image,
});

/** One description of a card from whatever is known about it, best source first (Card, Brief or Item). */
export function describe(...sources) {
  const known = sources.filter(Boolean).map(flat);
  const first = (key) => known.map((k) => k[key]).find((x) => x != null && x !== '') ?? null;
  const view = Object.fromEntries(['name', 'number', 'rarity', 'lang', 'setId', 'setName', 'setTotal', 'picture', 'preview'].map((key) => [key, first(key)]));
  return { ...view, numberText: numberText(view) };
}

function numberText({ number, setTotal }) {
  if (!number) return null;
  return setTotal && /^\d+$/.test(number) ? `${number}/${setTotal}` : `#${number}`;
}

/** The printing of a saved card, from what was saved with it: what there is to show offline. */
export function savedVariant(item) {
  if (!item) return null;
  const own = item.priceSource === 'manual';
  return {
    key: item.variant,
    label: item.variantLabel,
    finish: item.finish,
    price: item.marketPrice ?? null,
    source: own ? null : item.priceSource,
    basis: own ? null : item.priceBasis ?? null,
    // A worn or graded copy's price is an estimate for a different reason.
    estimate: Boolean(item.priceEstimate) && item.condition === 'NM' && !item.grade,
    asOf: item.priceAsOf,
    tcgplayer: null,
    cardmarket: null,
    saved: true,
  };
}

/**
 * Which printing is showing, which saved copy that is, and which copy could be changed to it.
 *   pick       the printing tapped, or null
 *   focusId    the saved copy the page is about, or null
 *   suggested  what a scan thinks it is
 */
export function pageState({ variants = [], copies = [], pick = null, focusId = null, suggested = null, removed = null }) {
  const focus = copies.find((c) => c.id === focusId) || null;
  const usual = defaultVariant(variants, suggested) || variants[0] || null;
  const owned = focus || (suggested ? null : copies[0]) || null;
  const ofCopy = (copy) => (copy.variant ? findVariant(variants, copy.variant) || savedVariant(copy) : usual || savedVariant(copy));
  const selected = findVariant(variants, pick) || (owned ? ofCopy(owned) : usual) || savedVariant(copies[0] || removed);
  const isSelected = (copy) => ofCopy(copy)?.key === selected?.key;
  const current = (focus && isSelected(focus) ? focus : copies.find(isSelected)) || null;
  return { selected, current, changeable: current ? null : focus || copies[0] || null };
}

/** Whether freshly fetched prices would change any of these saved copies. */
export const outOfDate = (copies, variants) =>
  copies.some((copy) => {
    const v = copy.variant ? findVariant(variants, copy.variant) : defaultVariant(variants);
    return v?.price != null && (v.price !== copy.marketPrice || v.key !== copy.variant);
  });

/** 'market' (what it sells for), 'asking' (what sellers want), 'converted' (from euros), 'estimate' or 'none'. */
export function priceKind(v) {
  if (v?.price == null) return 'none';
  if (v.source === 'cardmarket') return 'converted';
  if (v.basis === 'mid' || v.basis === 'low') return 'asking';
  return v.estimate ? 'estimate' : 'market';
}

const SOURCES = { tcgplayer: 'TCGplayer', cardmarket: 'Cardmarket' };

/** The price, short: "$12.30", "Asking $100,000.00", "About $9.00" or "No price". */
export function priceText(v) {
  const kind = priceKind(v);
  if (kind === 'none') return 'No price';
  return `${{ asking: 'Asking ', converted: 'About ', estimate: 'About ' }[kind] ?? ''}${money(v.price)}`;
}

/** Where a price comes from and when: "TCGplayer market · Dec 6". `brief` is for under a heading that says what kind it is. */
export function sourceText(v, { now, brief } = {}) {
  const kind = priceKind(v);
  if (kind === 'none') return '';
  let source = SOURCES[v.source] ?? (v.saved ? 'Saved price' : null);
  if (kind === 'converted') source += ', converted';
  if (v.basis === 'market' && !brief) source += ' market';
  return [source, dayText(v.asOf, now)].filter(Boolean).join(' · ');
}

export const priceLine = (v, now) => (priceKind(v) === 'none' ? 'No price yet' : [priceText(v), sourceText(v, { now })].filter(Boolean).join(' · '));

/** What the shops list it for, lowest to highest. */
export function rangeText(v) {
  const { low, high } = v?.tcgplayer || {};
  if (low == null) return null;
  if (high == null || high <= low) return priceKind(v) === 'asking' ? null : `Listed from ${money(low)}`;
  return `Listed for ${money(low)} to ${money(high)}`;
}

/** Why a price that isn't a market price should be taken with care. */
export function priceNote(v) {
  const kind = priceKind(v);
  if (kind === 'asking') return 'This is what sellers want, not what it sells for. It could sell for far less.';
  if (kind !== 'converted') return null;
  const mixed = v.firstEdition === 'mixed' ? ' It covers 1st Edition and regular copies together.' : '';
  return `A European price, changed to dollars.${mixed}`;
}

// Cardmarket's averages now and then jump to something absurd, like 0.02 for a card that sells for 20.
// The price we show leaves those out too (server/src/prices/cardmarket.js).
const believable = (n, usual) => !n || !usual || (n <= usual * 3 && n >= usual / 3);

/** A printing's Cardmarket prices, as [label, text] to list. */
export function cardmarketRows(euro) {
  if (!euro) return [];
  const { trend, avg7, avg30, low } = euro;
  const all = [['Trend', believable(trend, avg30) ? trend : null], ['7-day average', believable(avg7, avg30) ? avg7 : null], ['30-day average', avg30], ['Lowest asked', low]];
  return all.filter(([, n]) => n != null).map(([label, n]) => [label, money(n, euro.currency)]);
}

const difference = (now, before) => {
  if (now == null || before == null || Math.abs(now - before) < 0.005) return null;
  const amount = Math.round((now - before) * 100) / 100;
  return { amount, percent: before > 0 ? Math.round((amount / before) * 100) : null };
};

/** How one copy's price moved at the last update; null when it didn't or that isn't known. */
export const lastChange = (item) => difference(item?.price, item?.previousPrice);

/** What one copy has gained or lost since it was bought. */
export const gainOn = (item) => difference(item?.price, item?.paid);

/** "$4.20 (12%)" */
export const changeText = ({ amount, percent }) => `${money(Math.abs(amount))}${percent ? ` (${Math.abs(percent)}%)` : ''}`;

/** What was typed as a price: a number, null for nothing, or NaN for something that isn't one. */
export function parseMoney(text) {
  let t = String(text ?? '').replace(/[$\s]/g, '');
  if (!t) return null;
  // "12,50" is how much of the world writes 12.50; any other comma only groups digits.
  t = /^\d+,\d{1,2}$/.test(t) ? t.replace(',', '.') : t.replace(/,(?=\d{3}(\D|$))/g, '');
  const n = /^(\d+\.?\d*|\.\d+)$/.test(t) ? Math.round(Number(t) * 100) / 100 : NaN;
  return n <= 9999999 ? n : NaN;
}

const middle = (net) => (typeof net === 'number' ? net : (net.low + net.high) / 2);

/** Ways to sell, the one that leaves you most first. */
export const byKept = (options) => [...options].sort((a, b) => middle(b.net) - middle(a.net));

export const amountText = (net) => (typeof net === 'number' ? money(net) : `${money(net.low)} to ${money(net.high)}`);

/** The same in whole dollars, once cents don't matter: "$24 to $28". */
export function roughly(net) {
  const { low, high } = typeof net === 'number' ? { low: net, high: net } : net;
  if (low < 10) return amountText(net);
  const whole = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
  return Math.round(low) === Math.round(high) ? whole(low) : `${whole(low)} to ${whole(high)}`;
}

export const gradeText = (grade) => (grade ? `${grade.company} ${grade.value}` : null);
