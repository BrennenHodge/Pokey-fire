// Backs the collection up to the server and syncs it between devices. The first card creates an
// anonymous vault, and whoever holds its token (as a recovery code or a passkey) can open it. A device
// that's signed in (see account.js) uses its account's vault. Both sides merge with shared/merge.js, so sending something twice, or in
// any order, does no harm.
import { mergeMeta, quantityOf, stableText } from '../../shared/merge.js';
import { randomId } from './random';
import { baseOf, isAlert, mergeIn, moveApart, moveNew, sameBackup, toWire } from './records';
import { fromCode, toCode } from './recovery';
import { SYNCED_SETTINGS } from './settings';

const PUSH_DELAY_MS = 4000;
const PULL_EVERY_MS = 60_000;
const FIRST_RETRY_MS = 15_000;
const LAST_RETRY_MS = 30 * 60_000;
const BATCH = 200;
// A request that has to outlive the page may carry at most 64 KB.
const KEEPALIVE_BYTES = 60_000;

const VAULT = ['meta', 'vault'];
const DEVICE = ['meta', 'device'];
const ACCOUNT = ['meta', 'account'];
const EVERY_SETTING = SYNCED_SETTINGS.map((key) => ['meta', key]);
// Answers that mean this backup is gone for good, rather than out of reach.
const GONE = ['unknown-vault', 'wrong-token'];

const settingToWire = ({ value, updatedAt }) => ({ value, updatedAt });
const unsynced = (entry) => entry.synced !== entry.rev;
const same = (a, b) => stableText(a) === stableText(b);

export function createBackup({ engine, api, passkey, now, isOnline, locks, onChange }) {
  const vault = () => engine.map('meta').get('vault')?.value ?? null;
  const session = () => engine.map('meta').get('account')?.value?.session ?? null;
  const cards = () => [...engine.map('records').values()].filter((r) => !isAlert(r) && quantityOf(r) > 0);
  // Without a real database there's only something to sync if the owner asked to restore a backup.
  const started = () => engine.status().ready && (engine.trusted() || Boolean(vault()?.token));

  let live = { state: 'starting', error: null };
  let gone = false;
  let rejected = new Map(); // records the server won't take -> the rev it refused
  let retries = 0;
  let timer = null;
  let timerKind = null; // 'push' or 'retry'
  let running = null;

  function show(state, error = null) {
    live = { state, error };
    onChange();
  }

  // Only what is safely stored here is sent.
  const waiting = () => [...engine.saved('records').values()].filter((r) => unsynced(r) && rejected.get(r.id) !== r.rev);
  const savedSettings = () => SYNCED_SETTINGS.map((key) => [key, engine.saved('meta').get(key)]);
  const waitingSettings = () => savedSettings().filter(([, entry]) => entry && unsynced(entry));
  const hasChanges = () => waiting().length > 0 || (vault()?.token && waitingSettings().length > 0);

  function wait(kind, ms) {
    clearTimeout(timer);
    timerKind = kind;
    timer = setTimeout(() => sync().catch(() => {}), ms);
    timer.unref?.();
  }

  // A different vault has none of what we sent to the last one.
  const useVault = (chosen, { replace, account }) =>
    engine.mutate([VAULT, ACCOUNT, ['records'], ...EVERY_SETTING], (tx) => {
      const current = tx.get(...VAULT)?.value;
      if (current?.token && !replace) return current;
      const next = { vaultId: chosen.vaultId, token: chosen.token, seq: 0, lastSyncAt: null, off: false, passkey: Boolean(chosen.passkey) };
      tx.put(...VAULT, { value: next });
      if (account) tx.put(...ACCOUNT, { value: account });
      for (const id of tx.all('records').keys()) tx.mark('records', id, false, null);
      for (const key of EVERY_SETTING) tx.mark(...key, false);
      return next;
    });

  async function createVault() {
    const signedIn = session();
    const made = signedIn ? await api.accountVault(signedIn) : await api.vaultCreate();
    const used = await useVault(made, { replace: false });
    // Another tab got there first. (An account's vault has other devices' cards in it, so that one stays.)
    if (!signedIn && used.token !== made.token) api.vaultDelete(made.token).catch(() => {});
  }

  /** Saves one answer from the server: what it accepted, what changed elsewhere, and how far we've read. */
  function absorb(answer, { token, records, settings }) {
    const refused = new Set(answer.rejected || []);
    for (const r of records) if (refused.has(r.id)) rejected.set(r.id, r.rev);
    const incoming = (answer.records || []).filter((r) => r?.id && r.fields && r.counts);
    const incomingSettings = Object.entries(answer.meta || {}).filter(([key]) => SYNCED_SETTINGS.includes(key));
    const firstSent = new Set(records.filter((r) => r.synced == null).map((r) => r.id));
    const spare = new Map(incoming.filter((r) => engine.saved('records').has(r.id)).map((r) => [r.id, randomId(16)]));
    const ids = new Set([...[...records, ...incoming].map((r) => r.id), ...spare.values()]);
    return engine.mutate([VAULT, DEVICE, ...EVERY_SETTING, ...[...ids].map((id) => ['records', id])], (tx) => {
      const current = tx.get(...VAULT)?.value;
      if (current?.token !== token) return; // switched to another vault meanwhile
      const changed = new Set(incoming.map((r) => r.id));
      for (const sent of records) if (!refused.has(sent.id) && !changed.has(sent.id)) tx.mark('records', sent.id, tx.get('records', sent.id)?.rev === sent.rev, baseOf(sent));
      for (const [key, { rev }] of settings) if (tx.get('meta', key)?.rev === rev) tx.mark('meta', key, true);
      for (const remote of incoming) {
        const local = tx.get('records', remote.id);
        const spareId = spare.get(remote.id);
        const apart = local?.base ? moveNew : firstSent.has(remote.id) ? moveApart : null;
        const [ours, theirs] = (local && spareId && apart?.(local, remote, { device: tx.get(...DEVICE).value, spareId })) || [];
        if (ours) tx.put('records', ours.id, ours);
        const merged = theirs ?? mergeIn(local, remote);
        if (!local || !same(toWire(local), toWire(merged))) tx.put('records', remote.id, merged);
        tx.mark('records', remote.id, sameBackup(merged, remote), baseOf(remote));
      }
      for (const [key, remote] of incomingSettings) {
        const local = tx.get('meta', key);
        const merged = mergeMeta(local, remote);
        if (!local || !same(settingToWire(local), merged)) tx.put('meta', key, merged);
        tx.mark('meta', key, same(merged, settingToWire(remote)));
      }
      tx.put(...VAULT, { value: { ...current, seq: answer.seq, lastSyncAt: now() } });
    });
  }

  async function exchange(leaving) {
    const sent = new Map(); // id -> rev, so nothing is sent twice in one go
    const left = () => waiting().filter((r) => sent.get(r.id) !== r.rev);
    for (;;) {
      const { token, seq, off } = vault() || {};
      if (!token || off) return;
      const records = left().slice(0, BATCH);
      for (const r of records) sent.set(r.id, r.rev);
      const settings = waitingSettings();
      const body = { since: seq, records: records.map(toWire), meta: Object.fromEntries(settings.map(([key, entry]) => [key, settingToWire(entry)])) };
      const keepalive = leaving && JSON.stringify(body).length < KEEPALIVE_BYTES;
      const answer = await api.vaultSync(token, body, keepalive ? { keepalive } : undefined);
      await absorb(answer, { token, records, settings });
      if (!answer.more && !left().length) return;
    }
  }

  async function attempt(leaving) {
    show('syncing');
    try {
      if (!vault()?.token) await createVault();
      await exchange(leaving);
      retries = 0;
      gone = false;
      if (vault()?.off) show('off');
      else show('ok', rejected.size ? `${rejected.size} ${rejected.size === 1 ? 'card' : 'cards'} couldn’t be backed up.` : null);
    } catch (err) {
      gone = GONE.includes(err.code);
      if (err.code === 'offline') show('offline');
      else show('error', err.message);
      const delay = Math.max((err.retryAfter || 0) * 1000, Math.min(LAST_RETRY_MS, FIRST_RETRY_MS * 2 ** retries++));
      if (!gone) wait('retry', delay);
      throw err;
    }
  }

  // One sync at a time, in this tab and (where the browser can) across tabs.
  function sync({ leaving = false } = {}) {
    if (!started() || vault()?.off || (!vault()?.token && !cards().length)) return Promise.resolve();
    if (!isOnline()) {
      show('offline');
      return Promise.resolve();
    }
    clearTimeout(timer);
    timerKind = null;
    running ||= (locks && !leaving ? locks.request('pokey-fire-sync', () => attempt(leaving)) : attempt(leaving)).finally(() => {
      running = null;
    });
    return running;
  }

  const quietly = (options) => sync(options).catch(() => {});

  let seen = [];
  engine.subscribe(() => {
    if (!started() || vault()?.off || timerKind === 'retry') return;
    const current = [engine.saved('records'), ...savedSettings().map(([, entry]) => entry)];
    if (current.every((x, i) => x === seen[i])) return;
    seen = current;
    if (hasChanges()) wait('push', PUSH_DELAY_MS);
  });

  // Only one shared link comes out of a restore. Both keys are kept, or the other one could never be
  // turned off.
  const keepLinks = (theirs) =>
    engine.mutate([['meta', 'share'], ['meta', 'oldShares']], (tx) => {
      const ours = tx.get('meta', 'share');
      if (!ours || ours.value?.id === theirs?.id) return;
      const links = [...(tx.get('meta', 'oldShares')?.value || []), ours.value, theirs];
      tx.put('meta', 'oldShares', { value: links.filter(Boolean) });
    });

  async function restoreFrom({ vaultId, token, passkey: viaPasskey, account }) {
    // Make sure it opens before switching to it.
    let opened = await api.vaultSync(token, { since: 0, records: [], meta: {} });
    let theirs = opened.meta?.share;
    while (opened.more && !theirs) {
      opened = await api.vaultSync(token, { since: opened.seq, records: [], meta: {} });
      theirs = opened.meta?.share;
    }
    await keepLinks(theirs?.value);
    await running?.catch(() => {});
    rejected = new Map();
    await useVault({ vaultId, token, passkey: viaPasskey }, { replace: true, account });
    await sync();
    return { cards: cards().reduce((sum, r) => sum + quantityOf(r), 0) };
  }

  /** A restored backup's cards go on to the account's own, which this device keeps using. */
  async function bringHome(result) {
    if (!session()) return result;
    const own = await api.accountVault(session());
    return own.vaultId === vault()?.vaultId ? result : restoreFrom(own);
  }

  async function setVault(change) {
    await engine.mutate([VAULT], (tx) => tx.put(...VAULT, { value: change(tx.get(...VAULT)?.value || {}) }));
  }

  return {
    snapshot() {
      const v = vault();
      return { state: v?.off ? 'off' : live.state, error: v?.off ? null : live.error, lastSyncAt: v?.lastSyncAt ?? null, code: v?.token ? toCode(v.token) : null, passkey: Boolean(v?.passkey), passkeySupported: passkey.supported() };
    },
    // For account.js.
    token: () => vault()?.token ?? null,
    /** How many records aren't in the backup. */
    waiting: () => [...engine.map('records').values()].filter((r) => unsynced(r) && (isAlert(r) || quantityOf(r) > 0 || r.base)).length,
    settled: async () => {
      clearTimeout(timer);
      await running?.catch(() => {});
    },
    /** Signs in: switches to the account's vault, taking along the cards that are here. */
    async join(own, account) {
      await running?.catch(() => {});
      if (vault()?.vaultId === own.vaultId && !gone) {
        await engine.mutate([ACCOUNT], (tx) => tx.put(...ACCOUNT, { value: account }));
        quietly();
      } else await restoreFrom({ ...own, account });
    },
    /** The vault was deleted along with the account. */
    async detach() {
      await setVault(() => ({ off: true }));
      show('off');
    },
    /** Everything here was cleared. */
    forget() {
      clearTimeout(timer);
      timerKind = null;
      rejected = new Map();
      retries = 0;
      gone = false;
      show('starting');
    },
    start: () => quietly(),
    onShow: () => {
      if (now() - (vault()?.lastSyncAt ?? 0) > PULL_EVERY_MS) quietly();
    },
    onHide: () => {
      // A backup made while the page is closing would be lost: there'd be nobody to save its code.
      if (vault()?.token && hasChanges()) quietly({ leaving: true });
    },
    onOnline: () => {
      retries = 0;
      quietly();
    },
    actions: {
      syncNow: () => {
        retries = 0;
        return sync();
      },
      restore: async (code) => bringHome(await restoreFrom(fromCode(code))),
      async turnOff() {
        clearTimeout(timer);
        await setVault((v) => ({ ...v, off: true }));
        show('off');
      },
      async turnOn() {
        await setVault((v) => (gone ? { off: false } : { ...v, off: false }));
        gone = false;
        retries = 0;
        show('starting');
        await quietly();
      },
      /** Deletes the backup. The cards stay on this device. */
      async deleteCloud() {
        const token = vault()?.token;
        clearTimeout(timer);
        await running?.catch(() => {});
        if (token) {
          await api.vaultDelete(token).catch((err) => {
            if (err.code !== 'unknown-vault') throw err;
          });
        }
        await setVault(() => ({ off: true }));
        show('off');
      },
      async savePasskey() {
        if (!vault()?.token) await sync();
        const { token } = vault() || {};
        if (!token) throw new Error('Add a card first, so there’s something to back up.');
        const { options } = await api.vaultPasskey('register-options', {}, { token });
        await api.vaultPasskey('register', { response: await passkey.register(options) }, { token });
        await setVault((v) => ({ ...v, passkey: true }));
      },
      async restoreWithPasskey() {
        const { options } = await api.vaultPasskey('login-options', {});
        const found = await api.vaultPasskey('login', { response: await passkey.login(options) });
        return bringHome(await restoreFrom({ ...found, passkey: true }));
      },
    },
  };
}
