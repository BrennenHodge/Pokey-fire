import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('expo-constants', () => ({ default: {} }));
let live;
let calls;
let answer;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  calls = [];
  answer = (ids) => ({ prices: Object.fromEntries(ids.map((id) => [id, { variants: [{ key: id, price: 1 }] }])), missing: [] });
  const { api } = await import('../src/api.js');
  vi.spyOn(api, 'prices').mockImplementation(async (ids) => {
    calls.push(ids);
    return answer(ids);
  });
  live = await import('../src/livePrices.js');
});
afterEach(() => vi.useRealTimers());

const settle = async (promise) => {
  await vi.advanceTimersByTimeAsync(60);
  return promise;
};

test('joins calls made together, and asks for at most 100 cards at once', async () => {
  const many = Array.from({ length: 150 }, (_, i) => `c${i}`);
  const [a, b] = await settle(Promise.all([live.fetchPrices(many), live.fetchPrices(['c0', 'extra', null, 'extra'])]));
  expect(calls.map((c) => c.length)).toEqual([100, 51]);
  expect(a.size).toBe(150);
  expect([...b.keys()]).toEqual(['c0', 'extra']);
});

test('remembers prices for half an hour', async () => {
  await settle(live.fetchPrices(['a']));
  await settle(live.fetchPrices(['a']));
  expect(calls).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(31 * 60 * 1000);
  await settle(live.fetchPrices(['a']));
  expect(calls).toHaveLength(2);
});

test('leaves out cards without a price, and checks them again sooner', async () => {
  answer = () => ({ prices: {}, missing: ['a'] });
  expect((await settle(live.fetchPrices(['a']))).size).toBe(0);
  await vi.advanceTimersByTimeAsync(6 * 60 * 1000);
  await settle(live.fetchPrices(['a']));
  expect(calls).toHaveLength(2);
});

test('fails when nothing is known, and otherwise gives what it has', async () => {
  await settle(live.fetchPrices(['a']));
  answer = () => {
    throw new Error('You’re offline.');
  };
  await settle(expect(live.fetchPrices(['b'])).rejects.toThrow('You’re offline.'));
  expect([...(await settle(live.fetchPrices(['a', 'b']))).keys()]).toEqual(['a']);
  // An old price beats none.
  await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
  expect([...(await settle(live.fetchPrices(['a']))).keys()]).toEqual(['a']);
  answer = (ids) => ({ prices: Object.fromEntries(ids.map((id) => [id, { variants: [{ key: id, price: 2 }] }])), missing: [] });
  expect((await settle(live.fetchPrices(['b']))).get('b')[0].price).toBe(2);
});

test('the price a list shows', () => {
  const v = (price, more) => ({ key: `k${price}`, price, firstEdition: false, shadowless: false, stamped: false, estimate: false, source: 'tcgplayer', ...more });
  const brief = { id: 'a', name: 'A' };
  expect(live.listPrice(brief)).toBe(null);
  expect(live.listPrice(brief, null)).toEqual({ value: null, estimate: false, from: false });
  expect(live.listPrice(brief, [v(3)])).toEqual({ value: 3, estimate: false, from: false });
  expect(live.listPrice(brief, [v(30), v(3)])).toEqual({ value: 3, estimate: false, from: true });
  expect(live.listPrice({ ...brief, suggestedVariant: 'k30' }, [v(30), v(3)])).toEqual({ value: 30, estimate: false, from: false });
  expect(live.listPrice({ ...brief, prices: { variants: [v(4, { estimate: true })] } })).toMatchObject({ value: 4, estimate: true });
  expect(live.listPrice({ ...brief, marketPrice: 9, price: 7, priceEstimate: true }, [v(3)])).toEqual({ value: 7, estimate: true, from: false });
});
