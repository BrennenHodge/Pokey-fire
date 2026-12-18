import { stableText } from '../../shared/merge.js';

const DEFAULTS = {
  theme: 'system',
  name: '',
  priv: false,
  share: null,
  oldShares: [], // links another device's link took the place of, so that they can still be turned off
  lastRefresh: null,
  scan: { finish: 'auto', lang: 'en', autoAdd: true },
  seenIntro: false,
  login: null, // a sign-in email on its way: { request, email, at }
};

/** Settings that follow the owner to their other devices. The rest belong to one device. */
export const SYNCED_SETTINGS = ['name', 'scan', 'share'];

export function createSettings({ engine, now }) {
  const getSetting = (key) => {
    const entry = engine.map('meta').get(key);
    return entry ? entry.value : DEFAULTS[key] ?? null;
  };
  return {
    getSetting,
    /** Resolves to whether it was saved. A failure also shows in the store's status. */
    async setSetting(key, value) {
      if (stableText(value) === stableText(getSetting(key))) return true;
      const at = now();
      try {
        await engine.mutate([['meta', key]], (tx) => tx.put('meta', key, { value, updatedAt: Math.max(at, (tx.get('meta', key)?.updatedAt || 0) + 1) }));
        return true;
      } catch {
        return false;
      }
    },
  };
}
