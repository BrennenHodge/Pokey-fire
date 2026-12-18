// What's on the table at a card show: a stack being bought or sold, and the two sides of a trade.
// Saved as the setting 'show', so it's still there after closing the page or the app. `scans`: the scans in each list.
// A line is { id, cardId, variant, name, detail, image, price|null (one copy), estimate, quantity, choice?, typed? }.
//   choice: its printings differ in price and nobody has said which it is. typed: the price is one the owner typed.
import { defaultVariant, findVariant, needsChoice } from '../../shared/variants.js';
import { tradeBalance } from '../value/trade';
import { stateLabel } from '../portfolio/worth';
import { usd } from '../value/money';

export const EMPTY_SHOW = { tab: 'stack', percent: 70, stack: [], give: [], get: [], giveCash: 0, getCash: 0, givePercent: 100, getPercent: 100, scans: {} };

/** Saved state with anything missing filled in. */
export const readShow = (saved) => ({ ...EMPTY_SHOW, ...saved });

const MAX_COPIES = 999;

const detailOf = (setName, number, variantLabel, state) => [[setName, number && `#${number}`].filter(Boolean).join(' '), variantLabel, state].filter(Boolean).join(' · ');

/** A line for a card found by searching, in one printing (or none, when it has no prices). */
export function lineFromCard(brief, variant) {
  return {
    id: `${brief.id}~${variant?.key ?? 'none'}`,
    cardId: brief.id,
    variant: variant?.key ?? null,
    name: brief.name,
    detail: detailOf(brief.setName ?? brief.set?.name, brief.number, variant?.label),
    image: brief.imageSmall ?? brief.image ?? null,
    price: variant?.price ?? null,
    estimate: Boolean(variant?.estimate),
    quantity: 1,
  };
}

/** A line for a card found by searching, in its usual printing. `variants`: its printings. */
export const lineFromSearch = (brief, variants) => ({ ...lineFromCard(brief, defaultVariant(variants)), ...(needsChoice(variants) && { choice: true }) });

/** A line for one of the owner's own cards, at what it's worth in their collection. */
export function lineFromItem(item, quantity = 1) {
  return {
    id: `mine~${item.id}`,
    cardId: item.cardId,
    variant: null,
    name: item.name,
    detail: detailOf(item.setName, item.number, item.variantLabel, stateLabel(item)),
    image: item.image,
    price: item.price,
    estimate: Boolean(item.priceEstimate),
    quantity,
  };
}

/** The cards scanned, added to the collection (`items`) or only looked up: [{ scans, line }]. */
export function scannedCards(entries, items) {
  const own = new Map(items.map((i) => [i.id, i]));
  return entries
    .filter((e) => e.status === 'saved' || e.status === 'looked')
    .map(({ scans, status, card, variant, itemId, copies, choice }) => {
      const item = status === 'saved' && own.get(itemId);
      const line = item ? lineFromItem(item) : lineFromCard(card, findVariant(card.prices?.variants, variant));
      return { scans, line: { ...line, quantity: copies || 1, ...(choice && { choice: true }) } };
    });
}

/** The scans that a list has, of these cards: { [scan]: { copies, line (its id) } }. */
export const usedScans = (cards) => Object.fromEntries(cards.flatMap(({ scans, line }) => scans.map((scan, i) => [scan, { copies: i ? 0 : line.quantity, line: line.id }])));

/** Lines for what's been scanned since: new cards, and more copies of ones that were there. */
export function unusedScans(cards, used = {}) {
  const copies = ({ scans, line }) => line.quantity - scans.reduce((n, scan) => n + (used[scan]?.copies ?? 0), 0);
  return addLines([], cards.map((card) => ({ ...card.line, quantity: copies(card) })).filter((l) => l.quantity > 0)).reverse();
}

/**
 * What changes in `show` when scanned cards that are in it turn out to be something else, or null. They go with it, unless
 * the owner has put their own price on them.
 */
export function followScans(show, cards) {
  const change = {};
  for (const name of ['stack', 'give', 'get']) {
    let list = show[name];
    let used = show.scans[name];
    for (const { scans, line } of cards) {
      for (const scan of scans) {
        const was = used?.[scan];
        const there = was && list.find((l) => l.id === was.line);
        if (was && was.line !== line.id) {
          used = { ...used, [scan]: { ...was, line: line.id } };
          const quantity = Math.min(was.copies, there?.quantity ?? 0);
          if (quantity && !there.typed) list = addLines(editLine(list, there.id, { quantity: there.quantity - quantity }), [{ ...line, quantity }]);
        } else if (there?.choice && !line.choice) list = editLine(list, there.id, { choice: false });
      }
    }
    if (list !== show[name]) change[name] = list;
    if (used !== show.scans[name]) change.scans = { ...(change.scans ?? show.scans), [name]: used };
  }
  return Object.keys(change).length ? change : null;
}

/** Adds lines, newest first; a card that's already there gets more copies. */
export function addLines(list, lines) {
  let next = list;
  for (const line of lines) {
    const there = next.find((l) => l.id === line.id);
    if (there) next = next.map((l) => (l === there ? { ...l, quantity: Math.min(MAX_COPIES, l.quantity + line.quantity), ...(line.choice && { choice: true }) } : l));
    else next = [line, ...next];
  }
  return next;
}

/** Changes one line; no copies left removes it. */
export function editLine(list, id, patch) {
  return list.map((l) => (l.id === id ? { ...l, ...patch, quantity: Math.min(MAX_COPIES, patch.quantity ?? l.quantity) } : l)).filter((l) => l.quantity > 0);
}

/** The same line in another printing. It joins the line that already has that printing, if there is one. */
export function changePrinting(list, id, variant) {
  const line = list.find((l) => l.id === id);
  const nextId = `${line.cardId}~${variant.key}`;
  const place = line.detail.split(' · ')[0];
  const changed = { ...line, id: nextId, variant: variant.key, price: variant.price, estimate: Boolean(variant.estimate), choice: false, typed: false, detail: [place, variant.label].filter(Boolean).join(' · ') };
  if (nextId === id || !list.some((l) => l.id === nextId)) return list.map((l) => (l === line ? changed : l));
  return addLines(list.filter((l) => l !== line), [changed]);
}

/** Who owes whom: { give, get (dollars), even, text } for the headline of a trade. */
export function tradeSummary({ give, get, giveCash, getCash, givePercent, getPercent }) {
  const { yours, theirs } = tradeBalance(give, get, { yourPercent: givePercent, theirPercent: getPercent });
  const cash = (value, amount) => [{ price: Math.round((value + amount) * 100) / 100, quantity: 1 }];
  const { difference, even } = tradeBalance(cash(yours.value, giveCash), cash(theirs.value, getCash));
  const empty = !give.length && !get.length && !giveCash && !getCash;
  let text = 'Add cards or cash';
  if (!empty) text = even ? 'It’s an even trade' : difference > 0 ? `You owe them ${usd(difference)}` : `They owe you ${usd(difference)}`;
  return { give: yours.value + giveCash, get: theirs.value + getCash, difference, even, empty, text, unpriced: yours.unpriced + theirs.unpriced };
}

/** A typed amount or percentage, or null if it isn't one. */
export function parseAmount(text, max = 1_000_000) {
  const n = Number(String(text).replace(/[$,%\s]/g, ''));
  return String(text).trim() && Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : null;
}
