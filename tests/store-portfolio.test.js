import { expect, test } from 'vitest';
import { cardCount, itemValue, totalValue } from '../src/collection';
import { hiRes, itemsFromSnapshot, portfolioStats, snapshotItems } from '../src/portfolio';

const items = [
  { id: 'bulk', name: 'Bulk', price: 3, quantity: 40, setName: 'A' },
  { id: 'star', name: 'Star', price: 100, quantity: 1, setName: 'B', previousPrice: 90 },
  { id: 'none', name: 'Unpriced', price: null, quantity: 5, setName: 'B' },
];

test('the total and its change count every copy; the finest cards go by one', () => {
  const stats = portfolioStats(items);
  expect(stats).toMatchObject({ total: 220, cards: 46, setCount: 2, change: 10 });
  expect(stats.finest.map((i) => i.id)).toEqual(['star', 'bulk', 'none']);
  expect(portfolioStats([])).toMatchObject({ total: 0, cards: 0, change: 0, finest: [] });
});

test('money adds up to the cent', () => {
  expect(totalValue(Array.from({ length: 1000 }, () => ({ price: 0.1, quantity: 3 })))).toBe(300);
  expect(itemValue({ price: null, quantity: 2 })).toBe(0);
  expect(cardCount([{ quantity: 2 }, {}])).toBe(3);
});

test('a shared snapshot says which prices are estimates', () => {
  expect(snapshotItems([{ name: 'a', priceEstimate: true }, { name: 'b', priceSource: 'cardmarket' }, { name: 'c', price: 1 }]).map((i) => i.approx)).toEqual([true, true, false]);
  expect(itemsFromSnapshot([{ name: 'a', approx: true }, { name: 'b' }]).map((i) => i.priceEstimate)).toEqual([true, false]);
});

test('finds the full-size picture for both picture sources', () => {
  expect(hiRes('https://assets.tcgdex.net/en/base/base1/4/low.webp')).toBe('https://assets.tcgdex.net/en/base/base1/4/high.webp');
  expect(hiRes('https://tcgplayer-cdn.tcgplayer.com/product/42_200w.jpg')).toBe('https://tcgplayer-cdn.tcgplayer.com/product/42_in_1000x1000.jpg');
  expect(hiRes(null)).toBeNull();
});
