import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { openDb } from '../src/store/db';
import { memoryDb } from '../src/store/memory';
import { card, DAY, fakeApi, fakeStorage, makeStore, ready, START, until, variant } from './store-helpers.js';

const opened = [];
const tab = async (options) => {
  const made = await ready({ open: openDb, channel: new BroadcastChannel('store-test'), ...options });
  opened.push(made.store);
  return made;
};
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});
afterEach(() => {
  opened.splice(0).forEach((store) => store.stop());
  vi.useRealTimers();
});

const names = (store) => store.items().map((i) => [i.variant, i.quantity]);
const HOLO = 'tp-1-holofoil';
const REVERSE = 'tp-1-reverse';

describe('collection', () => {
  test('adds a card with everything a screen needs', async () => {
    const { store } = await ready();
    const { itemId, item } = await store.collection.addCard(card(), HOLO);
    expect(store.items()).toEqual([item]);
    expect(item).toEqual({
      id: itemId, cardId: 'sv03.5-199', lang: 'en', name: 'Charizard ex', setId: 'sv03.5', setName: '151', setTotal: 165, number: '199', rarity: 'Special illustration rare', image: 'https://img/low.webp',
      variant: HOLO, variantLabel: HOLO, finish: 'holofoil', condition: 'NM', grade: null, quantity: 1, price: 100, marketPrice: 100, manualPrice: null, gradedPrice: null, priceSource: 'tcgplayer', priceEstimate: false,
      priceAsOf: '2026-12-06T00:00:00Z', priceBasis: null, previousPrice: null, paid: null, note: '', addedAt: START, updatedAt: 1, manual: false, needsCheck: false,
    });
  });

  test('stacks the same printing, condition and grade, and nothing else', async () => {
    const { store } = await ready();
    const psa10 = { company: 'PSA', value: '10' };
    const one = await store.collection.addCard(card(), HOLO);
    const two = await store.collection.addCard(card(), HOLO, { quantity: 2 });
    expect(two.itemId).toBe(one.itemId);
    expect(two.item.quantity).toBe(3);
    await store.collection.addCard(card(), REVERSE);
    await store.collection.addCard(card(), HOLO, { condition: 'LP' });
    await store.collection.addCard(card(), HOLO, { grade: psa10 });
    await store.collection.addCard(card(), HOLO, { grade: psa10 });
    expect(store.items().map((i) => i.quantity).sort()).toEqual([1, 1, 2, 3]);
  });

  test('stacks onto a card saved under its old variant key', async () => {
    const { store } = await ready();
    const { itemId } = await store.collection.addCard(card('sv03.5-199', [variant('holofoil', 90)]), 'holofoil');
    expect((await store.collection.addCard(card(), HOLO)).itemId).toBe(itemId);
    expect(names(store)).toEqual([[HOLO, 2]]);
  });

  test('undoing an add leaves copies that were added since', async () => {
    const { store } = await ready();
    const { undo } = await store.collection.addCard(card(), HOLO, { quantity: 2 });
    await store.collection.addCard(card(), HOLO);
    await undo();
    expect(names(store)).toEqual([[HOLO, 1]]);
  });

  test('removing can be undone, and restored for 30 days', async () => {
    const { store, clock } = await ready();
    const { itemId } = await store.collection.addCard(card(), HOLO, { quantity: 3 });
    await store.collection.updateItem(itemId, { note: 'from Sam', paid: 12 });
    const { undo } = await store.collection.removeItem(itemId);
    expect(store.items()).toEqual([]);
    expect(store.removed()).toMatchObject([{ id: itemId, quantity: 3, note: 'from Sam', removedAt: START }]);
    await undo();
    expect(store.items()).toMatchObject([{ id: itemId, quantity: 3, note: 'from Sam', paid: 12 }]);
    expect(store.removed()).toEqual([]);

    await store.collection.removeItem(itemId);
    await store.collection.restoreRemoved(itemId);
    await store.collection.restoreRemoved(itemId);
    expect(names(store)).toEqual([[HOLO, 3]]);

    await store.collection.removeItem(itemId);
    clock.now += 31 * DAY;
    await store.collection.addCard(card('base1-4'), HOLO);
    expect(store.removed()).toEqual([]);
  });

  test('clearing everything can be undone', async () => {
    const { store } = await ready();
    await store.collection.addCard(card(), HOLO, { quantity: 2 });
    await store.collection.addCard(card('base1-4'), HOLO);
    const { undo } = await store.collection.clearAll();
    expect(store.items()).toEqual([]);
    await undo();
    expect(store.items().map((i) => i.quantity).sort()).toEqual([1, 2]);
  });

  test('many cards change at once, and all of them back', async () => {
    const { store } = await ready();
    const ids = [];
    for (const id of ['base1-4', 'base1-2', 'base1-15']) ids.push((await store.collection.addCard(card(id), HOLO, { quantity: 2, condition: id === 'base1-4' ? 'LP' : 'NM' })).itemId);
    const look = () => ids.map((id) => store.items().find((i) => i.id === id)).map((i) => (i ? [i.condition, i.quantity] : null));
    const worn = await store.collection.updateItems(ids.slice(0, 2), { condition: 'HP' });
    expect(look()).toEqual([['HP', 2], ['HP', 2], ['NM', 2]]);
    await worn.undo();
    expect(look()).toEqual([['LP', 2], ['NM', 2], ['NM', 2]]);
    const { undo } = await store.collection.removeItems(ids.slice(1));
    expect(look()).toEqual([['LP', 2], null, null]);
    await undo();
    expect(look()).toEqual([['LP', 2], ['NM', 2], ['NM', 2]]);
  });

  test('sets a quantity, and ignores one that isn’t a number', async () => {
    const { store } = await ready();
    const { itemId } = await store.collection.addCard(card(), HOLO);
    const { undo } = await store.collection.setQuantity(itemId, 5);
    await store.collection.setQuantity(itemId, '');
    await store.collection.setQuantity(itemId, undefined);
    expect(names(store)).toEqual([[HOLO, 5]]);
    await undo();
    expect(names(store)).toEqual([[HOLO, 1]]);
  });

  test('changes the variant, joining a stack that is already there, and back', async () => {
    const { store } = await ready();
    const { itemId } = await store.collection.addCard(card(), HOLO, { quantity: 2 });
    const other = await store.collection.addCard(card(), REVERSE);
    const moved = await store.collection.changeVariant(itemId, card(), REVERSE);
    expect(moved.itemId).toBe(other.itemId);
    expect(names(store)).toEqual([[REVERSE, 3]]);
    expect(store.removed()).toEqual([]);
    await moved.undo();
    expect(names(store).sort()).toEqual([[HOLO, 2], [REVERSE, 1]]);
  });

  test('copies with details of their own don’t lose them by joining a stack', async () => {
    const { store } = await ready();
    const { itemId } = await store.collection.addCard(card(), HOLO, { grade: { company: 'PSA', value: '10' } });
    const own = { note: 'signed', paid: 40, manualPrice: 300, gradedPrice: 250 };
    await store.collection.updateItem(itemId, own);
    const other = await store.collection.addCard(card(), REVERSE, { grade: { company: 'PSA', value: '10' } });
    const moved = await store.collection.changeVariant(itemId, card(), REVERSE);
    expect(moved.itemId).not.toBe(other.itemId);
    expect(store.items().find((i) => i.id === moved.itemId)).toMatchObject({ ...own, variant: REVERSE, quantity: 1 });
    expect(store.items().find((i) => i.id === other.itemId)).toMatchObject({ note: '', paid: null, quantity: 1 });
    await moved.undo();
    expect(names(store).sort()).toEqual([[HOLO, 1], [REVERSE, 1]]);
  });

  test('changing nothing is not an error', async () => {
    const { store } = await tab();
    await (await store.collection.updateItems([], { condition: 'LP' })).undo();
    expect(store.status().error).toBeNull();
  });

  test('“not this card” keeps what the owner wrote about the copy', async () => {
    const { store } = await ready();
    const { itemId } = await store.collection.addCard(card(), HOLO, { condition: 'LP', needsCheck: true });
    await store.collection.updateItem(itemId, { paid: 5, note: 'binder 2' });
    const same = await store.collection.replaceCard(itemId, card(), HOLO);
    expect(same.itemId).toBe(itemId);
    expect(store.items()[0].needsCheck).toBe(false);
    const { itemId: next } = await store.collection.replaceCard(itemId, card('base1-4', undefined, { name: 'Charizard' }), HOLO);
    expect(store.items()).toMatchObject([{ id: next, cardId: 'base1-4', name: 'Charizard', condition: 'LP', paid: 5, note: 'binder 2' }]);
  });

  test('only changes what may be edited, and cleans it', async () => {
    const { store } = await ready();
    const { itemId } = await store.collection.addCard(card(), HOLO);
    await store.collection.updateItem(itemId, { condition: 'SHINY', paid: '4.50', manualPrice: -2, note: 'x'.repeat(900), quantity: 99, cardId: 'other' });
    expect(store.items()[0]).toMatchObject({ condition: 'NM', paid: 4.5, manualPrice: null, quantity: 1, cardId: 'sv03.5-199' });
    expect(store.items()[0].note).toHaveLength(500);
    await store.collection.updateItem(itemId, { manualPrice: 250 });
    expect(store.items()[0]).toMatchObject({ price: 250, marketPrice: 100, priceSource: 'manual', priceEstimate: false });
  });

  test('uses the owner’s graded price only while the card has a grade', async () => {
    const { store } = await ready();
    const { itemId } = await store.collection.addCard(card(), HOLO);
    await store.collection.updateItem(itemId, { gradedPrice: 900 });
    expect(store.items()[0]).toMatchObject({ price: 100, priceSource: 'tcgplayer' });
    await store.collection.updateItem(itemId, { grade: { company: 'PSA', value: '10' } });
    expect(store.items()[0]).toMatchObject({ price: 900, priceSource: 'manual', priceAsOf: null, previousPrice: null });
  });

  test('says so when a card is gone', async () => {
    const { store } = await ready();
    await expect(store.collection.updateItem('nope', { note: 'x' })).rejects.toMatchObject({ code: 'gone' });
    expect(store.status().error).toBeNull();
  });

  test('an untouched item keeps its identity when another changes', async () => {
    const { store } = await ready();
    await store.collection.addCard(card(), HOLO);
    const [kept] = store.items();
    const list = store.items();
    expect(store.items()).toBe(list);
    await store.collection.addCard(card('base1-4'), HOLO);
    expect(store.items()).toContain(kept);
  });
});

describe('settings', () => {
  test('have defaults, and stay', async () => {
    const { store, db } = await ready();
    expect(store.getSetting('theme')).toBe('system');
    expect(store.getSetting('scan')).toBe(store.getSetting('scan'));
    const saving = store.setSetting('name', 'sam');
    expect(store.getSetting('name')).toBe('sam'); // straight away, so typing isn't jumpy
    await saving;
    expect((await ready({ db })).store.getSetting('name')).toBe('sam');
  });
});

describe('prices', () => {
  const prices = (...variants) => ({ 'sv03.5-199': { variants } });

  test('touch only price fields, and upgrade old variant keys', async () => {
    const { store } = await ready();
    const { itemId } = await store.collection.addCard(card('sv03.5-199', [variant('holofoil', 90, { asOf: '2026-12-01' })]), 'holofoil');
    await store.collection.updateItem(itemId, { note: 'mine', paid: 3 });
    const result = await store.collection.applyPrices(prices(variant(HOLO, 110, { legacyKeys: ['holofoil'], label: 'Holofoil' })), { at: START + 1000 });
    expect(result).toEqual({ updated: 1 });
    expect(store.items()).toMatchObject([{ id: itemId, variant: HOLO, variantLabel: 'Holofoil', price: 110, previousPrice: 90, note: 'mine', paid: 3, updatedAt: expect.any(Number) }]);
  });

  test('checking twice in a day keeps yesterday’s price as the previous one', async () => {
    const { store } = await ready();
    await store.collection.addCard(card('sv03.5-199', [variant(HOLO, 90, { asOf: '2026-12-05' })]), HOLO);
    await store.collection.applyPrices(prices(variant(HOLO, 100)), { at: START + 1 });
    await store.collection.applyPrices(prices(variant(HOLO, 100)), { at: START + 2 });
    expect(store.items()[0]).toMatchObject({ price: 100, previousPrice: 90 });
  });

  test('what somebody asks, after what it sold for, isn’t a rise in price', async () => {
    const { store } = await ready();
    await store.collection.addCard(card('sv03.5-199', [variant(HOLO, 9000, { basis: 'market', asOf: '2026-12-05' })]), HOLO);
    await store.collection.applyPrices(prices(variant(HOLO, 100000, { basis: 'low', estimate: true })), { at: START + 1 });
    expect(store.items()[0]).toMatchObject({ price: 100000, previousPrice: null });
  });

  test('a refresh that finds hardly any of the prices isn’t the day’s refresh', async () => {
    let known = ['s-0'];
    const api = fakeApi({ prices: vi.fn(async (ids) => ({ prices: Object.fromEntries(ids.filter((id) => known.includes(id)).map((id) => [id, { variants: [variant(HOLO, 7)] }])), missing: [] })) });
    const { store } = await ready({ api });
    const ids = Array.from({ length: 20 }, (_, i) => `s-${i}`);
    for (const id of ids) await store.collection.addCard(card(id), HOLO);
    expect(await store.refreshPrices()).toMatchObject({ updated: 1, failed: 19 });
    expect(store.getSetting('lastRefresh')).toBeNull();
    known = ids.slice(1);
    await store.refreshPrices();
    expect(store.getSetting('lastRefresh')).not.toBeNull();
  });

  test('a missing price or variant leaves the last one, with its own date', async () => {
    const { store } = await ready();
    await store.collection.addCard(card(), HOLO);
    await store.collection.applyPrices(prices(variant(HOLO, null, { asOf: null })), { at: START + 1 });
    await store.collection.applyPrices(prices(variant('tp-9-normal', 5)), { at: START + 2 });
    expect(store.items()[0]).toMatchObject({ price: 100, priceAsOf: '2026-12-06T00:00:00Z', variant: HOLO });
  });

  test('a card saved before it had any prices gets one, never the first edition’s', async () => {
    const { store } = await ready();
    await store.collection.addCard(card('sv03.5-199', []), null);
    expect(store.items()[0]).toMatchObject({ price: null, variant: null });
    await store.collection.applyPrices(prices(variant('tp-1-1st', 900, { firstEdition: true }), variant('tp-1-normal', 4)), { at: START + 1 });
    expect(store.items()[0]).toMatchObject({ price: 4, variant: 'tp-1-normal', needsCheck: true });
  });

  test('a printing the app had to pick is one to check', async () => {
    const { store } = await ready();
    await store.collection.addCard(card('sv03.5-199', []), null);
    await store.collection.applyPrices(prices(variant('tp-1-normal', 4), variant('tp-1-reverse', 40)), { at: START + 1 });
    expect(store.items()[0]).toMatchObject({ price: 4, variant: 'tp-1-normal', needsCheck: true });
  });

  test('a card added offline gets its price on reconnecting, however fresh the rest are', async () => {
    const online = { is: true };
    const api = fakeApi({ prices: vi.fn(async (ids) => ({ prices: ids.includes('base1-4') ? { 'base1-4': { variants: [variant(HOLO, 50)] } } : prices(variant(HOLO, 120)), missing: [] })) });
    const { store, events, clock } = await ready({ api, online });
    await store.collection.addCard(card(), HOLO);
    await store.refreshPrices();
    const lastRefresh = store.getSetting('lastRefresh');
    online.is = false;
    clock.now += 600_000;
    await store.collection.addCard(card('base1-4', []), null);
    online.is = true;
    events.onOnline();
    await until(() => store.items().every((i) => i.price != null));
    expect(api.prices).toHaveBeenLastCalledWith(['base1-4']);
    expect(store.getSetting('lastRefresh')).toBe(lastRefresh);
  });

  test('a card that has no price anywhere isn’t asked about over and over', async () => {
    const api = fakeApi({ prices: vi.fn(async (ids) => ({ prices: Object.fromEntries(ids.map((id) => [id, { variants: [] }])), missing: [] })) });
    const { store, events, clock } = await ready({ api });
    await store.collection.addCard(card('base1-4', []), null);
    await store.refreshPrices();
    for (let i = 0; i < 5; i++) {
      clock.now += 120_000;
      await events.onShow();
    }
    expect(api.prices).toHaveBeenCalledOnce();
    clock.now += 3_600_000;
    await events.onShow();
    await until(() => api.prices.mock.calls.length === 2);
  });

  test('refresh in an app that is left open, when it is looked at again', async () => {
    const api = fakeApi({ prices: vi.fn(async () => ({ prices: prices(variant(HOLO, 120)), missing: [] })) });
    const { store, events, clock } = await ready({ api });
    await store.collection.addCard(card(), HOLO);
    await store.refreshPrices();
    clock.now += DAY;
    await events.onShow();
    await until(() => api.prices.mock.calls.length === 2);
  });

  test('an alert is checked on start, even with no cards', async () => {
    const api = fakeApi({ prices: vi.fn(async () => ({ prices: prices(variant(HOLO, 120)), missing: [] })) });
    const { store, db } = await ready({ api });
    await store.alerts.add({ cardId: 'sv03.5-199', variant: HOLO, name: 'Charizard ex', image: null, direction: 'above', target: 110 });
    const { store: later } = await ready({ db, api });
    await until(() => later.alertList()[0].firedAt);
  });

  test('asking for a full refresh while a small one runs still refreshes everything', async () => {
    const answers = [];
    const api = fakeApi({ prices: vi.fn((ids) => new Promise((done) => answers.push(() => done({ prices: Object.fromEntries(ids.map((id) => [id, { variants: [variant(HOLO, 9)] }])), missing: [] })))) });
    const { store, clock } = await ready({ api });
    await store.setSetting('lastRefresh', new Date(START).toISOString());
    await store.collection.addCard(card(), HOLO);
    await store.collection.addCard(card('base1-4', []), null);
    clock.now += 3600_000;
    const small = store.refreshPrices({ force: false });
    await until(() => answers.length === 1);
    const full = store.refreshPrices();
    answers[0]();
    expect(await small).toMatchObject({ total: 1 });
    await until(() => answers.length === 2);
    answers[1]();
    expect(await full).toMatchObject({ total: 2, updated: 2 });
  });

  test('refreshing doesn’t lose a card added while it runs', async () => {
    let answer;
    const api = fakeApi({ prices: vi.fn(() => new Promise((resolve) => (answer = resolve))) });
    const { store } = await ready({ api });
    await store.collection.addCard(card(), HOLO);
    const refresh = store.refreshPrices();
    await until(() => answer);
    await store.collection.addCard(card('base1-4'), HOLO);
    answer({ prices: prices(variant(HOLO, 120)), missing: [] });
    expect(await refresh).toEqual({ updated: 1, failed: 0, total: 1 });
    expect(store.items().map((i) => i.price).sort()).toEqual([100, 120]);
  });

  test('refreshes in batches of 100, and only a success counts as a refresh', async () => {
    const api = fakeApi({ prices: vi.fn(async (ids) => ({ prices: Object.fromEntries(ids.map((id) => [id, { variants: [variant(HOLO, 7)] }])), missing: [] })) });
    const { store } = await ready({ api });
    await Promise.all(Array.from({ length: 150 }, (_, i) => store.collection.addCard(card(`s-${i}`), HOLO)));
    api.prices.mockRejectedValueOnce(new Error('You’re offline.')).mockRejectedValueOnce(new Error('You’re offline.'));
    expect(await store.refreshPrices()).toEqual({ updated: 0, failed: 150, total: 150, error: 'You’re offline.' });
    expect(store.getSetting('lastRefresh')).toBeNull();
    const onProgress = vi.fn();
    expect(await store.refreshPrices({ onProgress })).toEqual({ updated: 150, failed: 0, total: 150 });
    expect(api.prices.mock.calls.map(([ids]) => ids.length)).toEqual([100, 50, 100, 50]);
    expect(onProgress).toHaveBeenLastCalledWith({ done: 150, total: 150 });
    expect(store.getSetting('lastRefresh')).toBe(new Date(START).toISOString());
  });

  test('refresh on start, but only when they’re older than 20 hours', async () => {
    const api = fakeApi({ prices: vi.fn(async () => ({ prices: prices(variant(HOLO, 120)), missing: [] })) });
    const { store, db, clock } = await ready({ api });
    await store.collection.addCard(card(), HOLO);
    const { store: first } = await ready({ db, api, clock });
    await until(() => first.getSetting('lastRefresh'));
    expect(api.prices).toHaveBeenCalledOnce();
    clock.now += DAY / 2;
    const { store: later } = await ready({ db, api, clock });
    expect(await later.refreshPrices({ force: false })).toEqual({ updated: 0, failed: 0, total: 0 });
    clock.now += DAY / 2;
    await ready({ db, api, clock });
    await until(() => api.prices.mock.calls.length === 2);
  });

  test('set off an alert once, even for a card that isn’t owned', async () => {
    const api = fakeApi({ prices: vi.fn(async () => ({ prices: prices(variant(HOLO, 120)), missing: [] })) });
    const { store, clock } = await ready({ api });
    const id = await store.alerts.add({ cardId: 'sv03.5-199', variant: HOLO, name: 'Charizard ex', image: null, direction: 'above', target: 110 });
    await store.alerts.add({ cardId: 'sv03.5-199', variant: HOLO, name: 'Charizard ex', image: null, direction: 'below', target: 110 });
    expect(store.items()).toEqual([]);
    await store.refreshPrices();
    clock.now += DAY;
    await store.refreshPrices();
    const fired = store.alertList().filter((a) => a.firedAt);
    expect(fired).toMatchObject([{ id, firedAt: new Date(START).toISOString(), firedPrice: 120, seenAt: null }]);
    await store.alerts.markSeen(id);
    await store.alerts.remove(store.alertList().find((a) => !a.firedAt).id);
    expect(store.alertList()).toMatchObject([{ id, seenAt: expect.any(String) }]);
  });
});

describe('value history', () => {
  test('keeps one point per day', async () => {
    const { store, db, clock } = await ready();
    expect(store.history()).toEqual([]);
    await store.collection.addCard(card(), HOLO, { quantity: 2 });
    await ready({ db, clock });
    clock.now += DAY;
    const { store: next } = await ready({ db, clock });
    await until(() => next.history().length === 2);
    expect(next.history()).toMatchObject([{ total: 200, cards: 2 }, { total: 200, cards: 2 }]);
  });

  test('a collection that couldn’t be read doesn’t go down as worth nothing', async () => {
    const { store, db } = await ready();
    await store.collection.addCard(card(), HOLO);
    const real = db.transact;
    db.transact = async (reads, fn) => (reads.some(([name]) => name === 'images') ? Promise.reject(new Error('broken')) : real(reads, fn));
    const broken = await ready({ db });
    expect(broken.store.status()).toMatchObject({ ready: true, error: { code: 'read' } });
    expect(broken.store.history()).toEqual([]);
    db.transact = real;
    await broken.store.status().error.retry();
    expect(names(broken.store)).toEqual([[HOLO, 1]]);
    expect(broken.store.status().error).toBeNull();
  });
});

describe('scan queue', () => {
  test('survives a reload, and saving a card never rewrites a picture', async () => {
    const { store, db } = await ready();
    const id = await store.scanQueue.add({ image: 'x'.repeat(5000), lang: 'ja' });
    await store.scanQueue.update(id, { status: 'failed', tries: 1 });
    const written = [];
    const real = db.transact;
    db.transact = (reads, fn) => real(reads, (data) => {
      const writes = fn(data);
      written.push(...writes.map((w) => w.store));
      return writes;
    });
    await store.collection.addCard(card(), HOLO);
    await store.scanQueue.update(id, { status: 'waiting' });
    expect(written).not.toContain('images');
    const { store: again } = await ready({ db });
    expect(again.scanQueue.list()).toMatchObject([{ id, lang: 'ja', status: 'waiting', tries: 1, image: 'x'.repeat(5000) }]);
    await again.scanQueue.remove(id);
    expect(again.queue()).toEqual([]);
    await expect(again.scanQueue.update(id, { status: 'done' })).rejects.toMatchObject({ code: 'gone' });
  });
});

describe('when saving fails', () => {
  const failing = (db, error) => {
    const real = db.transact;
    db.transact = async () => Promise.reject(error);
    return () => {
      db.transact = real;
    };
  };

  test('the change is taken back and the problem shown, until something is saved again', async () => {
    const { store, db } = await ready();
    await store.collection.addCard(card(), HOLO);
    const repair = failing(db, new Error('disk error'));
    const adding = store.collection.addCard(card(), HOLO);
    expect(names(store)).toEqual([[HOLO, 2]]); // shown at once
    expect(store.status().saving).toBe(true);
    await expect(adding).rejects.toMatchObject({ code: 'write' });
    await expect(store.setSetting('name', 'sam')).resolves.toBe(false);
    expect(names(store)).toEqual([[HOLO, 1]]);
    expect(store.status()).toMatchObject({ saving: false, error: { code: 'write', message: 'Your last change wasn’t saved.' } });
    expect(store.status().error.retry).toBeNull(); // the owner does it again; nothing is replayed behind their back
    repair();
    await store.collection.addCard(card(), HOLO);
    expect(store.status().error).toBeNull();
    expect(names((await ready({ db })).store)).toEqual([[HOLO, 2]]);
  });

  test('cards from an older version that can’t be moved over yet are not just missing', async () => {
    const db = memoryDb();
    const storage = fakeStorage({ 'pokey-fire-v2': JSON.stringify({ items: [{ id: 'a1', cardId: 'base1-4', name: 'Charizard', quantity: 2 }] }) });
    const real = db.transact;
    let full = true;
    db.transact = (reads, fn) => real(reads, (data) => {
      const writes = fn(data);
      if (full && writes.some((w) => w.store === 'records')) throw new DOMException('no room', 'QuotaExceededError');
      return writes;
    });
    const { store } = await ready({ db, storage });
    expect(store.items()).toEqual([]);
    expect(store.status().error).toMatchObject({ code: 'prepare', message: expect.stringMatching(/safe/) });
    full = false;
    await store.status().error.retry();
    expect(store.status().error).toBeNull();
    expect(store.items()).toMatchObject([{ name: 'Charizard', quantity: 2 }]);
  });

  describe('exporting when the cards can’t be read', () => {
    const unreadable = async (storage) => {
      const db = memoryDb();
      const first = await ready({ db });
      await first.store.collection.addCard(card(), HOLO);
      const repair = failing(db, new Error('read error'));
      const { store } = await ready({ db, storage });
      expect(store.status().error.code).toBe('read');
      return { store, repair };
    };

    test('reads them again first', async () => {
      const { store, repair } = await unreadable();
      repair();
      expect(JSON.parse(await store.rescueJson()).records).toHaveLength(1);
    });

    test('falls back to what an older version saved', async () => {
      const text = JSON.stringify({ items: [{ id: 'a1', name: 'Pikachu' }] });
      const { store } = await unreadable(fakeStorage({ 'pokey-fire-v2': text }));
      expect(store.importText(await store.rescueJson(), 'x.json').rows).toHaveLength(1);
    });

    test('never hands over an empty file', async () => {
      const { store } = await unreadable();
      await expect(store.rescueJson()).rejects.toThrow(/couldn’t be read/);
    });
  });

  test('a full device is named as the reason, and the problem can be dismissed', async () => {
    const { store, db } = await ready();
    failing(db, new DOMException('no room', 'QuotaExceededError'));
    await expect(store.collection.addCard(card(), HOLO)).rejects.toMatchObject({ code: 'full' });
    expect(store.status().error.message).toMatch(/out of space/);
    store.status().error.dismiss();
    expect(store.status().error).toBeNull();
  });

  test('a save cut off by the app dying is either all there or not at all', async () => {
    const db = memoryDb();
    const { store } = await ready({ db });
    const { itemId } = await store.collection.addCard(card(), HOLO, { quantity: 2 });
    // The process dies before the transaction commits.
    const real = db.transact;
    db.transact = (reads, fn) => real(reads, (data) => {
      fn(data);
      return [];
    }).then(() => new Promise(() => {}));
    store.collection.changeVariant(itemId, card(), REVERSE);
    await new Promise((done) => setTimeout(done, 20));
    db.transact = real;
    expect(names((await ready({ db })).store)).toEqual([[HOLO, 2]]);
  });

  test('no database at all: the app still works, says so, and keeps the cards once it opens', async () => {
    let works = false;
    const real = memoryDb();
    const first = await ready({ db: real });
    await first.store.collection.addCard(card(), HOLO);
    const { store } = await ready({ open: async () => (works ? real : Promise.reject(Object.assign(new Error('x'), { code: 'unavailable' }))) });
    expect(store.status()).toMatchObject({ ready: true, error: { code: 'unavailable' } });
    await store.collection.addCard(card('base1-4'), HOLO);
    await store.status().error.retry();
    expect(store.status().error.code).toBe('unavailable');
    works = true;
    await store.status().error.retry();
    expect(store.status().error).toBeNull();
    expect(store.items().map((i) => i.cardId).sort()).toEqual(['base1-4', 'sv03.5-199']);
    expect((await ready({ db: real })).store.items()).toHaveLength(2);
  });

  test('changes made before loading finishes are kept', async () => {
    const { store } = makeStore();
    const adding = store.collection.addCard(card(), HOLO);
    await store.init();
    await adding;
    expect(names(store)).toEqual([[HOLO, 1]]);
  });
});

describe('two tabs', () => {
  test('both adding at once keeps every card, and both see them all', async () => {
    const [one, two] = [await tab(), await tab()];
    await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? one : two).store.collection.addCard(card(i % 4 < 2 ? 'sv03.5-199' : `s-${i}`), HOLO)));
    const total = (t) => t.store.items().reduce((sum, i) => sum + i.quantity, 0);
    await until(() => total(one) === 20 && total(two) === 20);
    const again = await tab();
    expect(total(again)).toBe(20);
    expect(again.store.items().find((i) => i.cardId === 'sv03.5-199').quantity).toBe(10);
  });

  test('edits in one don’t undo edits in the other', async () => {
    const one = await tab();
    const { itemId } = await one.store.collection.addCard(card(), HOLO);
    // This one doesn't hear from the other, so it works from an old picture of the card.
    const deaf = await tab({ channel: null });
    await one.store.collection.updateItem(itemId, { note: 'from tab one' });
    await one.store.collection.setQuantity(itemId, 4);
    await deaf.store.collection.updateItem(itemId, { paid: 9 });
    await deaf.store.collection.addCard(card(), HOLO);
    expect((await tab()).store.items()).toMatchObject([{ quantity: 5, note: 'from tab one', paid: 9 }]);
  });

  test('without a channel, coming back to the tab catches up', async () => {
    const one = await tab({ channel: null });
    const two = await tab({ channel: null });
    await one.store.collection.addCard(card(), HOLO);
    await one.store.scanQueue.add({ image: 'abc' });
    expect(two.store.items()).toEqual([]);
    await two.events.onShow();
    expect(names(two.store)).toEqual([[HOLO, 1]]);
    expect(two.store.queue()).toMatchObject([{ image: 'abc' }]);
  });

  test('settings follow', async () => {
    const [one, two] = [await tab(), await tab()];
    await one.store.setSetting('theme', 'dark');
    await until(() => two.store.getSetting('theme') === 'dark');
  });
});

test('asks the browser to keep the data once there is a card', async () => {
  const storageManager = { persisted: vi.fn(async () => false), persist: vi.fn(async () => true) };
  const { store } = await ready({ storageManager });
  await until(() => store.status().persisted === false);
  expect(storageManager.persist).not.toHaveBeenCalled();
  await store.collection.addCard(card(), HOLO);
  await until(() => store.status().persisted === true);
  await store.collection.addCard(card('base1-4'), HOLO);
  expect(storageManager.persist).toHaveBeenCalledOnce();
});

test('asks for cards that were there already too, but not every time', async () => {
  const storageManager = { persisted: vi.fn(async () => false), persist: vi.fn(async () => false) };
  const storage = fakeStorage({ 'pokey-fire-v2': JSON.stringify({ items: [{ id: 'a', name: 'Pikachu', cardId: 'base1-58' }] }) });
  const { db, clock } = await ready({ storageManager, storage });
  await until(() => storageManager.persist.mock.calls.length === 1);
  clock.now += 3_600_000;
  const again = () => ready({ storageManager, storage, db, clock });
  await again();
  await until(() => storageManager.persisted.mock.calls.length === 2);
  expect(storageManager.persist).toHaveBeenCalledOnce();
  clock.now += 8 * DAY;
  await again();
  await until(() => storageManager.persist.mock.calls.length === 2);
});
