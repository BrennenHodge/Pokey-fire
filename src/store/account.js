// The account this device is signed in to, if any. It is kept as ['meta', 'account']:
// { value: { session, user: { email, username } } }. The account's backup is what brings its cards (see backup.js).
import { randomId } from './random';

const ACCOUNT = ['meta', 'account'];
// About this device rather than about whoever is signed in. Older versions' cards must stay "migrated", or they'd come back.
const STAYS = ['theme', 'scan', 'seenIntro', 'migrated', 'scanDownload', 'scanReady', 'askedToKeep', 'lastRefresh', 'billing', 'autoScans'];

export function createAccount({ engine, api, backup, settings, now }) {
  const current = () => engine.map('meta').get('account')?.value ?? null;

  /** Saves what the server says about the account, unless it isn't this device's any more. */
  const learn = (session, user) =>
    engine.mutate([ACCOUNT], (tx) => {
      const value = tx.get(...ACCOUNT)?.value;
      if (value?.session === session) tx.put(...ACCOUNT, { value: user && { session, user } });
    });

  async function asMe(call) {
    const session = current()?.session;
    if (!session) throw new Error('Sign in first.');
    try {
      return await call(session);
    } catch (err) {
      if (err.code === 'signed-out') await learn(session, null);
      throw err;
    }
  }

  /** Cards, or photos of cards, that would be lost if this device forgot them now. */
  const unsaved = () => backup.waiting() + engine.map('scans').size;

  async function signInWith(send) {
    const answer = await send(backup.token());
    await backup.join(answer.vault, { session: answer.session, user: answer.user });
    return answer.user;
  }

  return {
    user: () => current()?.user ?? null,
    actions: {
      withGoogle: ({ credential, nonce }) => signInWith((vault) => api.accountGoogle({ credential, nonce, vault })),
      withLink: (link) => signInWith((vault) => api.accountVerify({ link, vault })),
      withCode: (request, code) => signInWith((vault) => api.accountVerify({ request, code, vault })),

      /** Finds out about changes made on another device, such as signing this one out. */
      async refresh() {
        if (!current()) return;
        await asMe(async (session) => learn(session, (await api.account(session)).user));
      },

      async setUsername(username) {
        await asMe(async (session) => {
          const { user } = await api.accountUsername(session, username);
          const before = current()?.user.username;
          await learn(session, user);
          // What shared pages are signed with, unless the owner chose something else.
          if (['', before].includes(settings.getSetting('name'))) await settings.setSetting('name', user.username);
        });
      },

      /**
       * Takes the account and its cards off this device. With cards that aren't in the backup yet, that
       * needs `force`; without it, this throws an 'unsaved' error that says how many.
       */
      async signOut({ force = false } = {}) {
        const session = current()?.session;
        if (!force) {
          await backup.actions.syncNow().catch(() => {});
          const count = unsaved();
          if (count) throw Object.assign(new Error('Some cards aren’t backed up yet.'), { code: 'unsaved', count });
        }
        await backup.settled();
        const device = `d${randomId(20)}`;
        await engine.mutate([['records'], ['meta'], ['scans'], ['images']], (tx) => {
          for (const store of ['records', 'scans', 'images']) for (const key of tx.all(store).keys()) tx.remove(store, key);
          for (const key of tx.all('meta').keys()) if (!STAYS.includes(key)) tx.remove('meta', key);
          // Copies are counted under this id, and the next owner's counts start from nothing.
          tx.put('meta', 'device', { value: device, updatedAt: now() });
        });
        backup.forget();
        if (session) api.accountSignOut(session).catch(() => {});
      },

      /** Deletes the account and its backup. The cards stay on this device. */
      async remove() {
        await asMe(async (session) => {
          await backup.settled();
          await api.accountDelete(session);
          await learn(session, null);
          await backup.detach();
        });
      },
    },
  };
}
