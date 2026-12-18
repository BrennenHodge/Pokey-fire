// Collections saved by older versions of the app, as one piece of JSON.
import { describe, expect, test } from 'vitest';
import { memoryDb } from '../src/store/memory';
import { fakeApi, fakeStorage, ready, START, variant } from './store-helpers.js';

const V2 = 'pokey-fire-v2';
const V1 = 'pokey-fire-demo-v1';

const old = (patch) => ({ id: 'lx1-aa', cardId: 'sv03.5-199', name: 'Charizard ex', setName: '151', setTotal: 165, number: '199', rarity: null, image: 'https://img/low.webp', variant: 'holofoil', variantLabel: 'Holofoil', priceSource: 'tcgplayer', quantity: 2, price: 90, previousPrice: 80, priceUpdated: '2026-12-01T00:00:00.000Z', addedAt: START - 1000, ...patch });
const state = (patch) => ({ theme: 'light', name: 'sam', priv: false, lastRefresh: '2026-12-01T00:00:00.000Z', share: { id: 'abc', key: 'k' }, items: [old(), old({ id: 'lx1-bb', cardId: 'base1-4', quantity: 1 })], ...patch });
const saved = (value, key = V2) => fakeStorage({ [key]: typeof value === 'string' ? value : JSON.stringify(value) });
const owned = (store) => store.items().map((i) => [i.id, i.quantity]).sort();

test('brings over every card and setting, and leaves the old copy alone', async () => {
  const storage = saved(state());
  const before = { ...storage.data };
  const { store } = await ready({ storage });
  expect(owned(store)).toEqual([['lx1-aa', 2], ['lx1-bb', 1]]);
  expect(store.items().find((i) => i.id === 'lx1-aa')).toMatchObject({
    cardId: 'sv03.5-199', setId: 'sv03.5', lang: 'en', variant: 'holofoil', finish: 'holofoil', price: 90, marketPrice: 90, manualPrice: null, previousPrice: 80,
    priceSource: 'tcgplayer', condition: 'NM', grade: null, manual: false, addedAt: START - 1000,
  });
  expect(['theme', 'name', 'seenIntro', 'lastRefresh'].map(store.getSetting)).toEqual(['system', 'sam', true, '2026-12-01T00:00:00.000Z']);
  expect(store.getSetting('share')).toEqual({ id: 'abc', key: 'k' });
  expect(store.status()).toMatchObject({ error: null, recovered: null });
  expect(storage.data).toEqual(before);
});

test('old variant keys stay until a price update knows the new one', async () => {
  const { store } = await ready({ storage: saved(state()) });
  await store.collection.applyPrices({ 'sv03.5-199': { variants: [variant('tp-1-holofoil', 99, { legacyKeys: ['holofoil'] })] } }, { at: START });
  expect(store.items().map((i) => [i.variant, i.price]).sort()).toEqual([['holofoil', 90], ['tp-1-holofoil', 99]]);
});

test('a chosen dark theme is kept', async () => {
  expect((await ready({ storage: saved(state({ theme: 'dark' })) })).store.getSetting('theme')).toBe('dark');
});

test('the very first version’s hand-typed cards come over with their own price', async () => {
  const { store } = await ready({ storage: saved({ theme: 'dark', name: 'sam', cards: [{ id: '1700000000000', name: 'My Pikachu', set: 'Base', raw: '12.5', photo: null }] }, V1) });
  expect(store.items()).toMatchObject([{ id: '1700000000000', name: 'My Pikachu', setName: 'Base', manual: true, price: 12.5, priceSource: 'manual', cardId: null }]);
});

test('runs once: a card deleted since doesn’t come back', async () => {
  const [db, storage] = [memoryDb(), saved(state())];
  const { store } = await ready({ db, storage });
  await store.collection.removeItem('lx1-aa');
  await store.setSetting('name', 'alex');
  const { store: again } = await ready({ db, storage });
  expect(owned(again)).toEqual([['lx1-bb', 1]]);
  expect(again.getSetting('name')).toBe('alex');
});

test('a card an old tab saved after the move is picked up, and nothing is brought back', async () => {
  const [db, storage] = [memoryDb(), saved(state())];
  const { store } = await ready({ db, storage });
  await store.collection.removeItem('lx1-aa');
  storage.data[V2] = JSON.stringify(state({ items: [old({ id: 'lx1-cc' }), ...state().items] }));
  expect(owned((await ready({ db, storage })).store)).toEqual([['lx1-bb', 1], ['lx1-cc', 2]]);
});

test('copies an old tab added after the move are picked up', async () => {
  const [db, storage] = [memoryDb(), saved(state())];
  const { store } = await ready({ db, storage });
  await store.collection.setQuantity('lx1-aa', 1);
  storage.data[V2] = JSON.stringify(state({ items: [old({ quantity: 5 }), old({ id: 'lx1-bb', cardId: 'base1-4', quantity: 1 })] }));
  for (let i = 0; i < 2; i++) expect(owned((await ready({ db, storage })).store)).toEqual([['lx1-aa', 4], ['lx1-bb', 1]]);
});

test('a link an old tab made after the move can still be turned off', async () => {
  const [db, storage] = [memoryDb(), saved(state())];
  const again = async (patch) => {
    storage.data[V2] = JSON.stringify(state(patch));
    return (await ready({ db, storage })).store.getSetting('oldShares');
  };
  const { store } = await ready({ db, storage });
  await store.setSetting('share', null); // turned off here
  expect(await again({ name: 'alex' })).toEqual([]);
  const link = { id: 'new', key: 'k2' };
  expect(await again({ share: link })).toEqual([link]);
  expect(await again({ share: link, name: 'sam' })).toEqual([link]);
});

test('two tabs doing it at once don’t double anything', async () => {
  const [db, storage] = [memoryDb(), saved(state())];
  const tabs = await Promise.all([ready({ db, storage }), ready({ db, storage }), ready({ db, storage })]);
  expect(owned((await ready({ db, storage })).store)).toEqual([['lx1-aa', 2], ['lx1-bb', 1]]);
  expect(owned(tabs[2].store)).toEqual([['lx1-aa', 2], ['lx1-bb', 1]]);
});

describe('damaged data', () => {
  const damagedKeys = (storage) => Object.keys(storage.data).filter((k) => k.includes('-damaged-'));

  test.each([
    ['cut off half way', JSON.stringify(state()).slice(0, 200)],
    ['not an object', '[]'],
    ['no cards in it', JSON.stringify({ name: 'sam' })],
    ['null', 'null'],
  ])('%s: kept safe, reported, and never overwritten', async (_name, raw) => {
    const [db, storage] = [memoryDb(), saved(raw)];
    const { store } = await ready({ db, storage });
    expect(store.status().recovered.message).toMatch(/copy/);
    expect(storage.data[V2]).toBe(raw);
    expect(storage.data[`${V2}-damaged-${START}`]).toBe(raw);
    // The next start doesn't make another copy.
    const { store: again } = await ready({ db, storage, clock: { now: START + 5 } });
    expect(damagedKeys(storage)).toHaveLength(1);
    expect(again.status().recovered).toBeNull();
  });

  test('one bad card doesn’t cost the others', async () => {
    const storage = saved(state({ items: [null, old(), { id: 'x' }, 'what'] }));
    const { store } = await ready({ storage });
    expect(owned(store)).toEqual([['lx1-aa', 2]]);
    expect(damagedKeys(storage)).toHaveLength(1);
  });

  test('no room for the copy doesn’t stop the app', async () => {
    const storage = saved('{broken');
    storage.setItem = async () => Promise.reject(new DOMException('full', 'QuotaExceededError'));
    const { store } = await ready({ storage });
    expect(store.status()).toMatchObject({ ready: true, error: null });
    expect(storage.data[V2]).toBe('{broken');
  });

  test('a read that fails is tried again next time, and nothing empty is saved', async () => {
    const [db, storage] = [memoryDb(), saved(state())];
    const working = storage.getItem;
    storage.getItem = async () => Promise.reject(new Error('busy'));
    const { store } = await ready({ db, storage });
    expect(store.status()).toMatchObject({ ready: true, recovered: { message: expect.stringMatching(/try again/) } });
    expect(store.items()).toEqual([]);
    await store.collection.addCard({ id: 'base1-58', name: 'Pikachu' }, null);
    storage.getItem = working;
    expect(storage.data).toEqual({ [V2]: JSON.stringify(state()) });
    expect((await ready({ db, storage })).store.items()).toHaveLength(3);
  });
});

test('losing the browser’s database and restoring a backup doesn’t double old cards', async () => {
  // The backup remembers one of the two cards being deleted.
  const storage = saved(state());
  const first = await ready({ storage });
  await first.store.collection.removeItem('lx1-aa');
  const wire = [];
  const api = fakeApi({
    vaultCreate: async () => ({ vaultId: 'v'.repeat(16), token: `${'v'.repeat(16)}-${'s'.repeat(32)}` }),
    vaultSync: async (_token, body) => {
      wire.push(...body.records);
      return { seq: 1, records: [], meta: {} };
    },
  });
  const synced = await ready({ db: first.db, storage, api });
  await synced.store.backup.syncNow();

  const restoreApi = fakeApi({ vaultSync: async (_token, { since }) => ({ seq: 2, records: since < 2 ? wire : [], meta: {} }) });
  const fresh = await ready({ db: memoryDb(), storage, api: restoreApi });
  expect(fresh.store.items()).toHaveLength(2); // the old copy again, until the backup says otherwise
  await fresh.store.backup.restore(synced.store.backupState().code);
  expect(owned(fresh.store)).toEqual([['lx1-bb', 1]]);
});
