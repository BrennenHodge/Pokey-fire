// Portfolio maths: the numbers behind the showcase, the share poster and the shared page.
import { cardCount, itemValue, totalValue } from './collection';

/** The full-size artwork for a card whose stored image is the small one. */
export const hiRes = (uri) => (typeof uri === 'string' ? uri.replace(/\/low\.(webp|png|jpg)$/, '/high.$1') : uri);

// Price bands, by what one copy is worth.
const TIERS = [
  { key: 'top', label: '$100 and up', min: 100 },
  { key: 'high', label: '$20 to $100', min: 20 },
  { key: 'mid', label: '$5 to $20', min: 5 },
  { key: 'low', label: 'Under $5', min: 0 },
];

const MAX_SET_ROWS = 6;

export function portfolioStats(items) {
  const ranked = [...items].sort((a, b) => itemValue(b) - itemValue(a));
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

  const top = ranked.slice(0, 5);
  const topValue = totalValue(top);
  const previousTotal = items.reduce((sum, i) => sum + (i.previousPrice ?? i.price ?? 0) * (i.quantity || 1), 0);

  return {
    ranked,
    total,
    cards,
    unique: items.length,
    setCount: allSets.length,
    setRows,
    tierRows: tierRows.filter((t) => t.cards > 0),
    top,
    topValue,
    topShare: total > 0 ? topValue / total : 0,
    best: ranked[0] || null,
    average: cards ? total / cards : 0,
    change: total - previousTotal,
    unpriced: items.filter((i) => !i.price).length,
  };
}

/** What gets published when a portfolio is shared: the cards and values, nothing else. */
export function snapshotItems(items) {
  return items.map((i) => ({
    cardId: i.cardId || null,
    name: i.name,
    setName: i.setName || '',
    number: i.number || '',
    rarity: i.rarity || null,
    image: i.image || null,
    variantLabel: i.variantLabel || '',
    approx: i.priceSource === 'cardmarket',
    quantity: i.quantity || 1,
    price: i.price || 0,
  }));
}

/** Shared items get the fields the showcase expects from collection items. */
export function itemsFromSnapshot(items) {
  return (items || []).map((i, index) => ({ ...i, id: `shared-${index}`, priceSource: i.approx ? 'cardmarket' : null, addedAt: -index }));
}

export const percent = (share) => (share > 0 && share < 0.01 ? 'under 1%' : `${Math.round(share * 100)}%`);

export const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
