import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetAll } from '../server/src/catalogue.js';
import { boundedCache } from '../server/src/prices/cache.js';
import { cardmarketPrices, headlineEur, shardKey, shardOf, syncCardmarket } from '../server/src/prices/cardmarket.js';
import { eurUsd } from '../server/src/prices/fx.js';
import { addDay, dayNumber, pointsOf } from '../server/src/prices/history.js';
import { finishKeyOf, groupRows, runSync } from '../server/src/prices/sync.js';
import { memoryServices } from '../server/src/services/memory.js';

const guide = (products) => `{"version":1,"createdAt":"2026-12-05T21:14:39+0100","priceGuides":[${products.map((p) => JSON.stringify(p)).join(',')}]}`;
const cmProduct = (idProduct, trend) => ({ idProduct, idCategory: 51, avg: trend, low: 1, trend, avg1: null, avg7: trend, avg30: trend, 'trend-holo': 0 });

// A pretend internet. Each address answers with text, or a function of the call count; anything else fails.
let calls;
function pretend(pages) {
  calls = [];
  vi.stubGlobal('fetch', async (url) => {
    calls.push(String(url));
    const page = pages[String(url).replace('https://tcgcsv.com', '')];
    const body = typeof page === 'function' ? page() : page;
    if (body === undefined) throw new Error('offline');
    return new Response(body);
  });
}
const CARDMARKET = 'https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_6.json';
const FX = 'https://api.frankfurter.dev/v1/latest?base=EUR&symbols=USD';
const groupsPage = (...ids) => JSON.stringify({ results: ids.map((groupId) => ({ groupId })) });
const pricesPage = (productId, marketPrice) =>
  JSON.stringify({ results: [{ productId, lowPrice: 1, midPrice: 2, highPrice: 3, marketPrice, subTypeName: 'Reverse Holofoil' }] });
const internet = () => ({
  '/last-updated.txt': '2026-12-06T20:05:18+0000',
  '/tcgplayer/3/groups': groupsPage(1, 2),
  '/tcgplayer/85/groups': groupsPage(3),
  '/tcgplayer/3/1/prices': pricesPage(10, 1.5),
  '/tcgplayer/3/2/prices': pricesPage(20, 2.5),
  '/tcgplayer/85/3/prices': pricesPage(30, 3.5),
  [FX]: JSON.stringify({ rates: { USD: 1.1 } }),
  [CARDMARKET]: guide([cmProduct(7, 5), cmProduct(8, 6)]),
});
const printings = JSON.stringify({ v: 'x', cards: { 'a-1': [[10, 1, 7, '', 'n', 1]] } });
const server = (vars = {}) => memoryServices({ vars, assets: { '/data/printings-en.json': printings } });
const stored = async (services, key) => JSON.parse(await services.blobs.get(key));
const groupCalls = () => calls.filter((c) => c.endsWith('/prices'));

beforeEach(() => {
  forgetAll();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('the nightly sync', () => {
  it('stores every group’s prices and history', async () => {
    pretend(internet());
    const services = server();
    expect(await runSync(services)).toEqual({ done: true, processed: 3, remaining: 0, errors: [] });
    expect(await stored(services, 'prices/1')).toEqual({ asOf: '2026-12-06T20:05:18.000Z', rows: { 10: { 'reverse-holofoil': [1.5, 1, 2, 3] } } });
    expect(pointsOf(await stored(services, 'history/3'), '30-reverse-holofoil')).toEqual([['2026-12-06', 3.5]]);
    expect((await stored(services, shardKey(shardOf(7)))).rows).toEqual({ 7: [5, 5, 5, 1, null, null, null, null] });
  });

  it('carries on where it stopped', async () => {
    pretend(internet());
    const services = server();
    // The rate, the date, two lists of groups, then one group.
    expect(await runSync(services, { maxRequests: 5 })).toMatchObject({ done: false, processed: 1, remaining: 2 });
    expect(await runSync(services)).toMatchObject({ done: true, processed: 2, remaining: 0 });
    expect(new Set(groupCalls()).size).toBe(3);
    expect(groupCalls()).toHaveLength(3);
  });

  it('does nothing more once the day’s prices are in', async () => {
    pretend(internet());
    const services = server();
    await runSync(services);
    expect(await runSync(services)).toMatchObject({ done: true, processed: 0 });
    expect(groupCalls()).toHaveLength(3);
  });

  it('makes at most one full pass a day, even if tcgcsv updates again', async () => {
    const pages = internet();
    pretend(pages);
    const services = server();
    await runSync(services);
    pages['/last-updated.txt'] = '2026-12-06T23:00:00+0000';
    expect(await runSync(services)).toMatchObject({ processed: 0 });
  });

  it('tries a failed group again next time and keeps the rest', async () => {
    const pages = internet();
    delete pages['/tcgplayer/3/1/prices'];
    pretend(pages);
    const services = server();
    const result = await runSync(services, { maxRequests: 8 });
    expect(result.done).toBe(false);
    expect(result.errors[0]).toMatch(/group 1/);
    expect(await services.blobs.get('prices/2')).not.toBeNull();
    pages['/tcgplayer/3/1/prices'] = pricesPage(10, 9);
    expect(await runSync(services)).toMatchObject({ done: true, processed: 1 });
    expect((await stored(services, 'prices/1')).rows[10]['reverse-holofoil'][0]).toBe(9);
  });

  it('keeps yesterday’s prices when tcgcsv is down', async () => {
    pretend({ [FX]: internet()[FX], [CARDMARKET]: internet()[CARDMARKET] });
    const services = server();
    await services.blobs.put('prices/1', '{"asOf":"old","rows":{}}');
    const result = await runSync(services);
    expect(result).toMatchObject({ done: false, processed: 0 });
    expect(await stored(services, 'prices/1')).toEqual({ asOf: 'old', rows: {} });
  });

  it('leaves tcgcsv alone when it is switched off', async () => {
    pretend(internet());
    expect(await runSync(server({ TCGCSV_OFF: '1' }))).toMatchObject({ done: true, processed: 0 });
    expect(calls.some((c) => c.includes('tcgcsv'))).toBe(false);
  });

  it('names finishes the way variant keys do', () => {
    expect(['Normal', 'Holofoil', 'Reverse Holofoil', '1st Edition Holofoil', 'Unlimited'].map(finishKeyOf)).toEqual([
      'normal', 'holofoil', 'reverse-holofoil', '1st-edition-holofoil', 'unlimited',
    ]);
    expect(groupRows([{ productId: 1, subTypeName: 'Normal', marketPrice: null, lowPrice: 0.1, midPrice: 0.2, highPrice: 9 }])).toEqual({ 1: { normal: [null, 0.1, 0.2, 9] } });
  });
});

describe('Cardmarket’s price guide', () => {
  it('is read in pieces, wherever they are cut', async () => {
    const text = guide([cmProduct(7, 5), cmProduct(8, 6), cmProduct(16, 7)]);
    for (const size of [1, 7, 64, 5000]) {
      const pieces = text.match(new RegExp(`[^]{1,${size}}`, 'g'));
      vi.stubGlobal('fetch', async () => ({ ok: true, body: pieces.map((p) => new TextEncoder().encode(p)) }));
      const services = server();
      expect(await syncCardmarket(services, new Set([7, 16]))).toBe(2);
      expect(await stored(services, shardKey(0))).toMatchObject({ asOf: '2026-12-05T20:14:39.000Z', rows: { 16: [7, 7, 7, 1, null, null, null, null] } });
    }
  });

  it('is refused when most products are missing', async () => {
    pretend({ [CARDMARKET]: guide([cmProduct(7, 5)]) });
    await expect(syncCardmarket(server(), new Set([7, 8, 9]))).rejects.toThrow(/incomplete/);
  });

  it('uses the reverse-holo columns for a reverse holo', () => {
    const row = [0.05, 0.05, 0.05, 0.02, 0.08, 0.14, 0.16, 0.02];
    expect(cardmarketPrices(row, false).trend).toBe(0.05);
    expect(cardmarketPrices(row, true).trend).toBe(0.08);
    expect(cardmarketPrices([null, null, null, null, 1.97, 1.69, 2.12, 0.8], false).trend).toBe(1.97);
    expect(cardmarketPrices([null, null, null, 5, null, null, null, null], false)).toBeNull();
  });

  it('does not quote a trend that the month’s sales contradict', () => {
    expect(headlineEur({ trend: 5.7, avg7: 6.9, avg30: 8.5 })).toBe(5.7);
    expect(headlineEur({ trend: 0.02, avg7: 384, avg30: 472 })).toBe(384); // Neo Genesis Lugia
    expect(headlineEur({ trend: null, avg7: null, avg30: 3 })).toBe(3);
  });
});

describe('price history', () => {
  const rows = (market) => ({ 1: { normal: [market, 1, 1, 1] } });
  const day = (n) => dayNumber('2026-01-01') + n;

  it('keeps a point per change and ends on the last day checked', () => {
    let h = null;
    [1, 1, 2, 2, 2].forEach((p, i) => (h = addDay(h, rows(p), day(i))));
    expect(pointsOf(h, '1-normal')).toEqual([['2026-01-01', 1], ['2026-01-03', 2], ['2026-01-05', 2]]);
    expect(pointsOf(h, 'nope')).toEqual([]);
  });

  it('gives the same answer when a day runs twice, and ignores days without a price', () => {
    let h = addDay(null, rows(1), day(0));
    h = addDay(addDay(h, rows(2), day(1)), rows(3), day(1));
    h = addDay(h, rows(null), day(2));
    expect(h.rows['1-normal']).toEqual([day(0), 100, day(1), 300]);
  });

  it('stays small: 400 days, daily for 90 and weekly before that', () => {
    let h = null;
    for (let i = 0; i < 800; i += 1) h = addDay(h, rows(1 + i / 100), day(i));
    const points = h.rows['1-normal'].length / 2;
    expect(points).toBeGreaterThan(125);
    expect(points).toBeLessThan(145);
    expect(h.rows['1-normal'][0]).toBeGreaterThanOrEqual(day(800 - 400 - 8));
  });
});

describe('the exchange rate', () => {
  it('is remembered, and a failed lookup falls back to the last good one', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const services = server();
    pretend({ [FX]: JSON.stringify({ rates: { USD: 1.2 } }) });
    expect(await eurUsd(services)).toBe(1.2);
    expect(await eurUsd(services)).toBe(1.2);
    expect(calls).toHaveLength(1);
    pretend({});
    forgetAll();
    vi.setSystemTime(Date.now() + 10 * 86400000);
    expect(await eurUsd(services)).toBe(1.2);
  });

  it('is null when it has never been known', async () => {
    pretend({ [FX]: '{"rates":{"USD":-1}}' });
    expect(await eurUsd(server())).toBeNull();
  });
});

describe('the cache', () => {
  it('shares a lookup under way, forgets the oldest, and serves a stale answer during an outage', async () => {
    const cache = boundedCache({ max: 2, ttl: 1000 });
    const load = vi.fn(async () => 'x');
    const visitor = {};
    await Promise.all([cache.get(visitor, 'a', load), cache.get(visitor, 'a', load)]);
    expect(load).toHaveBeenCalledTimes(1);
    await cache.get(visitor, 'b', load);
    await cache.get(visitor, 'c', load);
    await cache.get(visitor, 'a', load);
    expect(load).toHaveBeenCalledTimes(4);

    vi.useFakeTimers({ toFake: ['Date'] });
    const down = vi.fn(async () => {
      throw new Error('down');
    });
    await cache.get(visitor, 'a', load);
    vi.setSystemTime(Date.now() + 5000);
    expect(await cache.get(visitor, 'a', down)).toBe('x');
    expect(await cache.get(visitor, 'a', down)).toBe('x'); // not asked again straight away
    expect(down).toHaveBeenCalledTimes(1);
    await expect(cache.get(visitor, 'new', down)).rejects.toThrow('down');
  });

  it('never leaves one visitor waiting for another’s lookup', async () => {
    const cache = boundedCache({ max: 2, ttl: 1000 });
    cache.get({}, 'a', () => new Promise(() => {}));
    const visitor = {};
    expect(await cache.get(visitor, 'a', async () => 'x')).toBe('x');
    expect(await cache.get({}, 'a', async () => 'y')).toBe('x'); // but a finished one is everyone's
  });
});
