// The app's own data: the collection, settings, alerts, scans waiting to be identified, and backup.
// Screens read it with the hooks below; a change made anywhere shows everywhere, other tabs included.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useSyncExternalStore } from 'react';
import { api } from '../api';
import { openDb } from './db';
import * as events from './events';
import { passkey } from './passkey';
import { createStore } from './store';

const { navigator } = globalThis;

const store = createStore({
  open: openDb,
  storage: AsyncStorage,
  api,
  passkey,
  events,
  channel: typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('pokey-fire'),
  locks: navigator?.locks ?? null,
  storageManager: navigator?.storage ?? null,
});

const useStore = (read) => useSyncExternalStore(store.subscribe, read, read);

/** Loads everything. Never throws: problems show up in useStoreStatus(). */
export const initStore = store.init;

export const useStoreStatus = () => useStore(store.status);
export const useItems = () => useStore(store.items);
/** Cards removed in the last 30 days; `quantity` is how many copies there were. */
export const useRemoved = () => useStore(store.removed);
export const useValueHistory = () => useStore(store.history);
export const useAlerts = () => useStore(store.alertList);
export const useScanQueue = () => useStore(store.queue);
export const useBackup = () => useStore(store.backupState);
/** { email, username } of whoever is signed in, or null. `username` is null until they choose one. */
export const useAccount = () => useStore(store.accountUser);

export const { getSetting, setSetting, collection, alerts, scanQueue, backup, account, refreshPrices, rescueJson, exportCsv, importText, applyImport } = store;

export function useSetting(key) {
  const value = useStore(() => getSetting(key));
  const setValue = useCallback((next) => setSetting(key, typeof next === 'function' ? next(getSetting(key)) : next), [key]);
  return [value, setValue];
}

export { deviceId } from './device';
