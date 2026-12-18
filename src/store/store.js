// Puts the parts of the store together. The app uses one (see index.js); tests make their own.
import { quantityOf } from '../../shared/merge.js';
import { createAccount } from './account';
import { createAlerts, toAlerts } from './alerts';
import { createBackup } from './backup';
import { createCollection } from './collection';
import { createEngine, StoreError } from './engine';
import { importText } from './importers';
import { legacyText, migrateLegacy } from './migrate';
import { createPrices, recordValue } from './prices';
import { randomId } from './random';
import { isAlert, mergeIn, toItem } from './records';
import { createScanQueue, toQueue } from './scans';
import { createSettings } from './settings';
import { createTransfer, toCsv, toJson } from './transfer';

const REMOVED_DAYS = 30;
const HISTORY_DELAY_MS = 1500;
const FRESHEN_EVERY_MS = 60 * 60 * 1000;
const ASK_EVERY_MS = 7 * 86_400_000;
const RECOVERED = 'Some cards saved by an older version were damaged. A copy of that data has been kept.';
const UNREAD = 'Cards saved by an older version couldn’t be read. We’ll try again next time you open the app.';

/** Remembers the last answer until one of the things it was made from changes. */
function derive(sources, make) {
  let last = null;
  let value;
  return () => {
    const now = sources();
    if (!last || now.some((x, i) => x !== last[i])) {
      last = now;
      value = make(...now);
    }
    return value;
  };
}

/** What was only held in memory, merged into the real database. */
function carryOver(tx, held) {
  for (const [id, record] of held.records) tx.put('records', id, mergeIn(tx.get('records', id), record));
  for (const [key, entry] of held.meta) if (!tx.get('meta', key)) tx.put('meta', key, entry);
  for (const store of ['scans', 'images']) for (const [id, entry] of held[store]) tx.put(store, id, entry);
}

/**
 * open: opens the database. storage: AsyncStorage, for older versions' data. channel: a
 * BroadcastChannel between tabs. locks, storageManager: the browser's navigator.locks and .storage.
 */
export function createStore({ open, storage, api, channel = null, passkey, events, locks = null, storageManager = null, now = Date.now, wait = (ms) => new Promise((done) => setTimeout(done, ms)) }) {
  const subscribers = new Set();
  const emit = () => subscribers.forEach((listener) => listener());

  async function prepare(run) {
    // Counts are kept under this id. It lives and dies with the database: if the browser clears it,
    // the next one must not continue the old one's counts. (Starts with a letter for the server.)
    await run([['meta', 'device']], (tx) => {
      if (!tx.get('meta', 'device')) tx.put('meta', 'device', { value: `d${randomId(20)}` });
    });
    const { damaged, unread } = await migrateLegacy({ storage, run, now: now() });
    if (damaged || unread) engine.setStatus({ recovered: { message: unread ? UNREAD : RECOVERED } });
  }

  const engine = createEngine({ open, channel, prepare, carryOver });
  const settings = createSettings({ engine, now });

  async function keepForGood() {
    const persisted = await storageManager?.persist?.().catch(() => null);
    if (typeof persisted === 'boolean') engine.setStatus({ persisted });
  }

  /** Cards from an older version, say, came without anybody asking. Some browsers ask the owner, so not every time. */
  function stayKept(persisted) {
    engine.setStatus({ persisted });
    if (persisted || !items().length || now() - (settings.getSetting('askedToKeep') ?? 0) < ASK_EVERY_MS) return;
    settings.setSetting('askedToKeep', now());
    keepForGood();
  }

  // An item is rebuilt only when its record changes, so a list row can tell whether to redraw.
  let itemCache = new Map();
  const items = derive(
    () => [engine.map('records')],
    (records) => {
      const next = new Map();
      for (const r of records.values()) {
        if (isAlert(r) || quantityOf(r) === 0) continue;
        const cached = itemCache.get(r.id);
        next.set(r.id, cached && cached.counts === r.counts && cached.fields === r.fields ? cached : { counts: r.counts, fields: r.fields, item: toItem(r) });
      }
      itemCache = next;
      return [...next.values()].map((x) => x.item).sort((a, b) => b.addedAt - a.addedAt);
    },
  );
  const removed = derive(
    () => [engine.map('records')],
    (records) =>
      [...records.values()]
        .filter((r) => r.fields.removed && quantityOf(r) === 0 && now() - r.fields.removed.at < REMOVED_DAYS * 86_400_000)
        .map((r) => ({ ...toItem(r), quantity: r.fields.removed.copies, removedAt: r.fields.removed.at }))
        .sort((a, b) => b.removedAt - a.removedAt),
  );
  const alertList = derive(() => [engine.map('records')], toAlerts);
  const queue = derive(() => [engine.map('scans'), engine.map('images')], toQueue);
  const noHistory = [];
  const history = () => engine.map('meta').get('history')?.value ?? noHistory;

  const collection = createCollection({ engine, now, onFirstCard: keepForGood });
  const prices = createPrices({ engine, api, now, settings, collection });
  const transfer = createTransfer({ engine, api, now, wait, onAdded: keepForGood });

  let backupState = null;
  const backup = createBackup({
    engine,
    api,
    passkey,
    now,
    isOnline: events.isOnline,
    locks,
    onChange: () => {
      backupState = null;
      emit();
    },
  });
  const account = createAccount({ engine, api, backup, settings, now });
  engine.subscribe(() => {
    backupState = null;
    emit();
  });

  function freshenPrices() {
    if (events.isOnline()) prices.refreshPrices({ force: false }).catch(() => {});
  }

  const noteValue = () => recordValue({ engine, now, items: items() }).catch(() => {});
  let valueTimer = null;
  function noteValueSoon() {
    clearTimeout(valueTimer);
    valueTimer = setTimeout(noteValue, HISTORY_DELAY_MS);
    valueTimer.unref?.();
  }

  let starting = null;
  let stopListening = () => {};
  let freshenTimer = null;
  async function start() {
    await engine.start();
    noteValue();
    let valued = engine.saved('records');
    engine.subscribe(() => {
      if (engine.saved('records') === valued) return;
      valued = engine.saved('records');
      noteValueSoon();
    });
    stopListening = events.listen({
      onShow: async () => {
        // Other tabs normally say what they changed; this covers browsers where they can't.
        await engine.reload([['records'], ['meta'], ['scans']]);
        const missing = queue().filter((scan) => !scan.image);
        if (missing.length) await engine.reload(missing.map(({ id }) => ['images', id]));
        backup.onShow();
        freshenPrices();
      },
      onHide: backup.onHide,
      onOnline: () => {
        backup.onOnline();
        freshenPrices();
      },
    });
    storageManager?.persisted?.().then(stayKept, () => {});
    backup.start();
    if (events.isOnline()) account.actions.refresh().catch(() => {});
    freshenPrices();
    // An app that is never closed or hidden.
    freshenTimer = setInterval(freshenPrices, FRESHEN_EVERY_MS);
    freshenTimer.unref?.();
  }

  // A backup's prices are as old as the cards in it.
  const restored = async (result) => {
    const found = await result;
    keepForGood();
    prices.refreshPrices().catch(() => {});
    return found;
  };

  const exportJson = () => toJson({ records: engine.map('records'), history: history(), now: now() });

  return {
    init: () => (starting ||= start()),
    subscribe(listener) {
      subscribers.add(listener);
      return () => subscribers.delete(listener);
    },
    status: engine.status,
    items,
    removed,
    alertList,
    queue,
    history,
    backupState: () => (backupState ||= backup.snapshot()),
    ...settings,
    collection,
    alerts: createAlerts({ engine, now }),
    scanQueue: createScanQueue({ engine, now, list: queue }),
    refreshPrices: prices.refreshPrices,
    backup: {
      ...backup.actions,
      restore: (code) => restored(backup.actions.restore(code)),
      restoreWithPasskey: () => restored(backup.actions.restoreWithPasskey()),
    },
    accountUser: account.user,
    account: {
      ...account.actions,
      withGoogle: (arrival) => restored(account.actions.withGoogle(arrival)),
      withLink: (link) => restored(account.actions.withLink(link)),
      withCode: (request, code) => restored(account.actions.withCode(request, code)),
    },
    exportJson,
    /** The collection as a file, even when it couldn't be opened normally. Rejects rather than hand over an empty one. */
    async rescueJson() {
      if (engine.status().ready && !engine.trusted()) await engine.load();
      if (engine.trusted() || items().length) return exportJson();
      const old = await legacyText(storage);
      if (!old) throw new StoreError('Your cards couldn’t be read, so there’s nothing to export yet.', 'read');
      return old;
    },
    exportCsv: () => toCsv(items()),
    importText,
    applyImport: transfer.applyImport,
    /** For tests: lets go of the database, as closing the tab would. */
    stop() {
      stopListening();
      clearTimeout(valueTimer);
      clearInterval(freshenTimer);
      channel?.close();
      engine.close();
    },
  };
}
