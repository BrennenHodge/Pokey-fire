// Set-up shared by the store tests.
import { vi } from 'vitest';
import { memoryDb } from '../src/store/memory';
import { createStore } from '../src/store/store';

export const DAY = 86_400_000;
export const START = Date.parse('2026-12-06T12:00:00Z');

export const variant = (key, price, extra) => ({ key, legacyKeys: [], label: key, finish: 'holofoil', firstEdition: false, shadowless: false, stamped: false, productId: null, price, source: price == null ? null : 'tcgplayer', estimate: false, asOf: '2026-12-06T00:00:00Z', ...extra });

export const card = (id = 'sv03.5-199', variants = [variant('tp-1-holofoil', 100, { legacyKeys: ['holofoil'] }), variant('tp-1-reverse', 20)], extra = {}) => ({
  id, lang: 'en', name: 'Charizard ex', number: '199', rarity: 'Special illustration rare', image: 'https://img/high.webp', imageSmall: 'https://img/low.webp',
  set: { id: 'sv03.5', name: '151', total: 165 }, prices: { currency: 'USD', variants }, ...extra,
});

/** AsyncStorage over a plain object. */
export const fakeStorage = (data = {}) => ({
  data,
  getItem: async (key) => data[key] ?? null,
  setItem: async (key, value) => {
    data[key] = value;
  },
});

export function fakeApi(overrides) {
  const unused = (name) => vi.fn(async () => Promise.reject(Object.assign(new Error(`${name} is not expected here`), { status: 503, code: 'off' })));
  return { search: unused('search'), card: unused('card'), prices: unused('prices'), vaultCreate: unused('vaultCreate'), vaultSync: unused('vaultSync'), vaultDelete: unused('vaultDelete'), vaultPasskey: unused('vaultPasskey'), ...overrides };
}

/** A store with a clock the test can move. `db` is kept, so a second store can open the same one. */
export function makeStore({ db = memoryDb(), open = async () => db, storage = fakeStorage(), api = fakeApi(), clock = { now: START }, online = { is: true }, ...rest } = {}) {
  const fired = {};
  const events = {
    isOnline: () => online.is,
    listen(handlers) {
      Object.assign(fired, handlers);
      return () => {};
    },
  };
  const passkey = { supported: () => false };
  const store = createStore({ open, storage, api, events, passkey, now: () => clock.now, wait: async () => {}, ...rest });
  return { store, clock, api, db, storage, online, events: fired };
}

export async function ready(options) {
  const made = makeStore(options);
  await made.store.init();
  return made;
}

/** Waits for something to become true. */
export const until = (check) => vi.waitFor(() => {
  if (!check()) throw new Error('not yet');
}, { timeout: 2000, interval: 5 });
