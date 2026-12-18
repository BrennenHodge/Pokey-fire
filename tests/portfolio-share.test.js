import { expect, test } from 'vitest';
import { portfolioStats, SHARE_LIMIT, sizeLabel, snapshotItems } from '../src/portfolio';

test('the best cards go by one copy; cards without a price come last', () => {
  const items = [
    { id: 'none', price: null, quantity: 1 },
    { id: 'bulk', price: 3, quantity: 40 },
    { id: 'star', price: 100, quantity: 1 },
  ];
  expect(portfolioStats(items).finest.map((i) => i.id)).toEqual(['star', 'bulk', 'none']);
});

test('only real sets are counted', () => {
  const stats = portfolioStats([{ price: 1, quantity: 2, setName: 'A' }, { price: 1, quantity: 1, setName: 'A' }, { price: 1, quantity: 1 }]);
  expect(sizeLabel(stats)).toBe('4 cards from 1 set');
  expect(sizeLabel(portfolioStats([{ price: 1, quantity: 1, setName: '' }]))).toBe('1 card');
});

test('a shared card says whose price it is and what state it’s in, before anything that could be cut off', () => {
  const [own, played, plain] = snapshotItems([
    { name: 'a', price: 40, priceSource: 'manual', variantLabel: 'Holofoil', grade: { company: 'PSA', value: '10' } },
    { name: 'b', price: 4, priceSource: 'tcgplayer', variantLabel: 'x'.repeat(80), condition: 'LP' },
    { name: 'c', price: 4, priceSource: 'tcgplayer', variantLabel: 'Holofoil', condition: 'NM', note: 'secret', paid: 1 },
  ]);
  expect(own.variantLabel).toBe('Owner’s value · PSA 10 · Holofoil');
  expect(played.variantLabel).toMatch(/^Lightly Played · x+$/);
  expect(played.variantLabel).toHaveLength(60);
  expect(plain.variantLabel).toBe('Holofoil');
  expect(plain).not.toHaveProperty('note');
  expect(plain).not.toHaveProperty('paid');
});

test('a huge collection shares its most valuable cards', () => {
  const items = Array.from({ length: SHARE_LIMIT + 5 }, (_, i) => ({ name: String(i), price: i, quantity: 1 }));
  const shared = snapshotItems(items);
  expect(shared).toHaveLength(SHARE_LIMIT);
  expect(shared.at(-1).price).toBe(5);
});
