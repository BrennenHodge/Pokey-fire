import { expect, test } from 'vitest';
import { nearest, plot, within } from '../src/portfolio/chart';
import { gains } from '../src/portfolio/gains';
import { freshness, gridNote, isOwnValue, movement, priceLabel, refreshMessage, signedMoney, stateLabel } from '../src/portfolio/worth';

test('an estimate says About, the owner’s own figure says so, no price is no price', () => {
  const market = { price: 12.3, priceSource: 'tcgplayer', variantLabel: 'Holofoil' };
  const own = { price: 40, priceSource: 'manual', variantLabel: 'Holofoil' };
  expect(priceLabel(market)).toBe('$12.30');
  expect(priceLabel({ ...market, priceEstimate: true }, 24.6)).toBe('About $24.60');
  expect(priceLabel({ price: null, priceEstimate: true })).toBe('No price');
  expect([isOwnValue(own), isOwnValue(market), isOwnValue({ ...own, price: null })]).toEqual([true, false, false]);
  expect([gridNote(own), gridNote(market), gridNote({ price: 1 })]).toEqual(['Your value', 'Holofoil', '']);
});

test('a grade comes before a condition, and Near Mint goes without saying', () => {
  expect(stateLabel({ grade: { company: 'PSA', value: '9' }, condition: 'LP' })).toBe('PSA 9');
  expect(stateLabel({ condition: 'LP' })).toBe('Lightly Played');
  expect(stateLabel({ condition: 'NM' })).toBeNull();
});

test('changes in value', () => {
  expect(signedMoney(-3)).toBe('−$3.00');
  expect(signedMoney(1234.5)).toBe('+$1,234.50');
  expect(movement(110, 10)).toEqual({ amount: 10, percent: 10 });
  expect(movement(90, -10)).toEqual({ amount: -10, percent: -10 });
  expect(movement(100, 0.001)).toBeNull();
  expect(movement(5, 5).percent).toBeNull();
});

test('only says prices were updated when some were', () => {
  expect(refreshMessage({ updated: 5, failed: 0, total: 5 })).toEqual({ text: 'Prices updated', tone: 'info' });
  expect(refreshMessage({ updated: 4, failed: 1, total: 5, error: 'x' })).toMatchObject({ text: 'Prices updated, except for 1 card.', retry: true });
  expect(refreshMessage({ updated: 0, failed: 5, total: 5, error: 'You’re offline.' })).toEqual({ text: 'Prices weren’t updated. You’re offline.', tone: 'bad', retry: true });
  expect(refreshMessage({ updated: 0, failed: 0, total: 5 }).text).toBe('No newer prices were found.');
  expect(refreshMessage({ updated: 0, failed: 0, total: 0 }).text).toMatch(/None of your cards/);
  expect([freshness('today'), freshness('Dec 1, 2026'), freshness(null)]).toEqual(['Prices updated today', 'Prices updated on Dec 1, 2026', null]);
});

const points = [
  { date: '2026-10-01', total: 100 },
  { date: '2026-11-20', total: 300 },
  { date: '2026-12-06', total: 200 },
];

test('a chart needs two points, and places them by date', () => {
  expect(plot(points.slice(0, 1), { width: 300, height: 100 })).toBeNull();
  const { dots, line, area } = plot(points, { width: 300, height: 100, pad: 10 });
  expect(dots.map((d) => d.y)).toEqual([90, 10, 50]);
  expect(dots[0].x).toBe(1);
  expect(dots[2].x).toBe(290);
  // 50 of the 66 days along.
  expect(dots[1].x).toBeCloseTo(1 + (289 * 50) / 66, 0);
  expect(line).toMatch(/^M1 90L/);
  expect(area.endsWith('Z')).toBe(true);
  expect(nearest(dots, 280).point).toBe(points[2]);
});

test('a value that never changed is a level line', () => {
  const { dots } = plot(points.map((p) => ({ ...p, total: 5 })), { width: 100, height: 40 });
  expect(dots.map((d) => d.y)).toEqual([20, 20, 20]);
});

test('a period counts back from the last point', () => {
  expect(within(points, 30)).toEqual(points.slice(1));
  expect(within(points, Infinity)).toBe(points);
  expect(within([], 30)).toEqual([]);
});

test('what was paid is only compared with cards that have both figures', () => {
  expect(gains([{ paid: 2, price: 5, quantity: 3 }, { paid: 9, price: null, quantity: 1 }, { price: 50, quantity: 1 }])).toEqual({ cards: 3, paid: 6, value: 15 });
  expect(gains([{ price: 5, quantity: 1 }])).toBeNull();
});
