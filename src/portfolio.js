// Portfolio maths: the numbers behind the showcase, the share poster and the shared page.
import { cardCount, itemValue, totalValue } from './collection';
import { isOwnValue, stateLabel } from './portfolio/worth';

/** The full-size artwork for a card whose stored image is the small one. */
export const hiRes = (uri) => (typeof uri === 'string' ? uri.replace(/\/low\.(webp|png|jpg)$/, '/high.$1').replace(/_200w\.jpg$/, '_in_1000x1000.jpg') : uri);

// Price bands, by what one copy is worth.
const TIERS = [
  { key: 'top', label: '$100 and up', min: 100 },
  { key: 'high', label: '$20 to $100', min: 20 },
  { key: 'mid', label: '$5 to $20', min: 5 },
  { key: 'low', label: 'Under $5', min: 0 },
];

const MAX_SET_ROWS = 6;

// Two rankings that are easy to mix up: forty $3 cards are a bigger holding than one $100 card,
// but the $100 card is the more valuable card.
const byValue = (a, b) => itemValue(b) - itemValue(a);
export const byCopyPrice = (a, b) => (b.price || 0) - (a.price || 0);

export function portfolioStats(items) {
  const finest = [...items].sort(byCopyPrice).slice(0, 5);
  const total = totalValue(items);
  const cards = cardCount(items);

  const sets = new Map();
  for (const item of items) {
    const name = item.setName || 'Other cards';
    const row = sets.get(name) || { label: name, value: 0, cards: 0 };
    row.value += itemValue(item);
    row.cards += item.quantity || 1;
    sets.set(name, row);
  }
  const allSets = [...sets.values()].sort((a, b) => b.value - a.value);
  let setRows = allSets;
  if (allSets.length > MAX_SET_ROWS) {
    const rest = allSets.slice(MAX_SET_ROWS - 1);
    setRows = [
      ...allSets.slice(0, MAX_SET_ROWS - 1),
      { label: `${rest.length} other sets`, value: rest.reduce((sum, r) => sum + r.value, 0), cards: rest.reduce((sum, r) => sum + r.cards, 0) },
    ];
  }

  const tierRows = TIERS.map((t) => ({ ...t, value: 0, cards: 0 }));
  for (const item of items) {
    const row = tierRows.find((t) => (item.price || 0) >= t.min);
    row.value += itemValue(item);
    row.cards += item.quantity || 1;
  }

  const previousTotal = items.reduce((sum, i) => sum + (i.previousPrice ?? i.price ?? 0) * (i.quantity || 1), 0);

  return {
    total,
    cards,
    setCount: new Set(items.map((i) => i.setName).filter(Boolean)).size,
    setRows,
    tierRows: tierRows.filter((t) => t.cards > 0),
    finest,
    change: total - previousTotal,
  };
}

/** The most cards one shared page can hold. */
export const SHARE_LIMIT = 2000;

/** What gets published when a portfolio is shared: the cards and values, nothing else. */
export function snapshotItems(items) {
  const shared = items.length > SHARE_LIMIT ? [...items].sort(byValue).slice(0, SHARE_LIMIT) : items;
  return shared.map((i) => ({
    cardId: i.cardId || null,
    name: i.name,
    setName: i.setName || '',
    number: i.number || '',
    rarity: i.rarity || null,
    image: i.image || null,
    // Whose price it is and the grade or condition travel in the printing's label, first so they aren't cut off.
    variantLabel: [isOwnValue(i) && 'Owner’s value', stateLabel(i), i.variantLabel].filter(Boolean).join(' · ').slice(0, 60),
    approx: Boolean(i.priceEstimate) || i.priceSource === 'cardmarket',
    quantity: i.quantity || 1,
    price: i.price || 0,
  }));
}

/** Shared items get the fields the showcase expects from collection items. */
export function itemsFromSnapshot(items) {
  return (items || []).map((i, index) => ({ ...i, id: `shared-${index}`, price: i.price || null, priceEstimate: Boolean(i.approx), addedAt: -index }));
}

export const percent = (share) => (share > 0 && share < 0.01 ? 'under 1%' : `${Math.round(share * 100)}%`);

/** "39 cards from 13 sets" */
export const sizeLabel = ({ cards, setCount }) => plural(cards, 'card') + (setCount ? ` from ${plural(setCount, 'set')}` : '');

export const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
