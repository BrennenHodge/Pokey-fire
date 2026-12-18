// The hooks screens use, on the app's own store.
import 'fake-indexeddb/auto';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { expect, test, vi } from 'vitest';
import { card } from './store-helpers.js';

vi.mock('expo-constants', () => ({ default: {} }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: async () => null, setItem: async () => {} } }));
vi.stubGlobal('fetch', async () => Response.json({}, { status: 503 }));
const store = await import('../src/store');

function show(hook) {
  let value;
  renderToString(createElement(() => {
    value = hook();
    return null;
  }));
  return value;
}

test('show the collection, and change it', async () => {
  expect(show(store.useStoreStatus)).toMatchObject({ ready: false });
  await Promise.all([store.initStore(), store.initStore()]);
  expect(show(store.useStoreStatus)).toEqual({ ready: true, saving: false, error: null, recovered: null, persisted: null });
  const { itemId } = await store.collection.addCard(card(), 'tp-1-holofoil');
  expect(show(store.useItems)).toMatchObject([{ id: itemId, price: 100 }]);
  for (const hook of [store.useRemoved, store.useValueHistory, store.useAlerts, store.useScanQueue]) expect(show(hook)).toBeInstanceOf(Array);
  expect(show(store.useBackup)).toMatchObject({ passkey: false, code: null });

  const [theme, setTheme] = show(() => store.useSetting('theme'));
  expect(theme).toBe('system');
  await setTheme((t) => (t === 'system' ? 'dark' : t));
  expect(show(() => store.useSetting('theme'))[0]).toBe('dark');
  expect(store.deviceId()).toMatch(/^[a-z0-9]{16,40}$/);
});
