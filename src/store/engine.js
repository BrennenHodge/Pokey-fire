// Keeps a copy of the database in memory for the screens, and makes every change an atomic
// database transaction. A change shows straight away; if it can't be saved it is taken back and
// status.error says so.
import { memoryDb, STORES } from './memory';

const MESSAGES = {
  unavailable: 'This browser isn’t letting Poke Fire save. Cards you add now will be gone when you close it.',
  blocked: 'Close your other Poke Fire tabs to finish updating.',
  outdated: 'Poke Fire was updated in another tab. Reload this one to keep saving.',
  read: 'Your saved cards couldn’t be opened.',
  full: 'This device is out of space, so your last change wasn’t saved.',
  write: 'Your last change wasn’t saved.',
  prepare: 'Your cards are safe, but couldn’t all be opened. This device may be out of space.',
};

// What the next change that does get saved puts right.
const WRITE_ERRORS = ['full', 'write'];

/** Something the person asked for that can't be done. The message is safe to show. */
export class StoreError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'StoreError';
    this.code = code;
  }
}

function codeOf(err) {
  if (err.code === 'outdated' || err.code === 'unavailable') return err.code;
  return err.name === 'QuotaExceededError' || /quota|disk is full/i.test(err.message) ? 'full' : 'write';
}

/**
 * What a change works with. `maps` is { [store]: Map }. Every value carries `rev`, which goes up
 * with each change, `synced`, the rev that was last backed up, and `base`, what the backup had then.
 */
function transaction(reads, maps) {
  const allowed = new Set(reads.map(([store, key]) => (key === undefined ? store : `${store} ${key}`)));
  const changed = new Map();
  const check = (store, key) => {
    if (!allowed.has(store) && !allowed.has(`${store} ${key}`)) throw new Error(`${store} ${key} was not read in this transaction`);
  };
  const tx = {
    get(store, key) {
      check(store, key);
      const change = changed.get(`${store} ${key}`);
      return (change ? change.value : maps[store].get(key)) ?? null;
    },
    all(store) {
      const map = new Map(maps[store]);
      for (const c of changed.values()) if (c.store === store) c.value === null ? map.delete(c.key) : map.set(c.key, c.value);
      return map;
    },
    put(store, key, value) {
      const before = tx.get(store, key);
      changed.set(`${store} ${key}`, { store, key, value: { ...value, rev: (before?.rev || 0) + 1, synced: before?.synced ?? null, base: before?.base ?? null } });
    },
    remove(store, key) {
      check(store, key);
      changed.set(`${store} ${key}`, { store, key, value: null });
    },
    /** Notes that an entry is (or is no longer) the same as its backup. base: what that has. */
    mark(store, key, synced, base) {
      const value = tx.get(store, key);
      if (value) changed.set(`${store} ${key}`, { store, key, value: { ...value, synced: synced ? value.rev : null, base: base === undefined ? value.base : base } });
    },
    writes: () => [...changed.values()],
  };
  return tx;
}

/** Writes into `next`, a copy of `base` whose maps are only copied once something in them changes. */
function writeInto(next, base, writes) {
  for (const { store, key, value } of writes) {
    if (next[store] === base[store]) next[store] = new Map(base[store]);
    if (value === null) next[store].delete(key);
    else next[store].set(key, value);
  }
  return next;
}

const everything = STORES.map((store) => [store]);

/**
 * open(callbacks) -> database (see memory.js). channel: a BroadcastChannel, or null.
 * prepare(run) is called once the database is open, before anything is shown; run(reads, change) is
 * a transaction. carryOver(tx, maps) merges what was only held in memory into the real database.
 */
export function createEngine({ open, channel = null, prepare = async () => {}, carryOver = () => {} }) {
  let db = null;
  let temporary = false; // true while running on memory because the real database wouldn't open
  let loaded = false;
  let saved = Object.fromEntries(STORES.map((store) => [store, new Map()]));
  let view = saved;
  let pending = [];
  let status = { ready: false, saving: false, error: null, recovered: null, persisted: null };
  const listeners = new Set();

  const emit = () => listeners.forEach((listener) => listener());

  function setStatus(patch) {
    status = { ...status, ...patch };
    emit();
  }

  function setError(code, retry = null) {
    setStatus({ error: { code, message: MESSAGES[code], retry, dismiss: () => setStatus({ error: null }) } });
  }

  // What's on screen: what's saved, plus the changes still being saved.
  function refresh() {
    view = { ...saved };
    for (const op of pending) {
      try {
        const tx = transaction(op.reads, view);
        op.change(tx);
        writeInto(view, saved, tx.writes());
      } catch {
        // It can't be shown yet (the collection may still be loading). Saving it decides.
      }
    }
    const saving = pending.length > 0;
    if (saving !== status.saving) status = { ...status, saving };
    emit();
  }

  // Transactions take turns, starting once the database is open.
  let opened;
  let turn = new Promise((resolve) => {
    opened = resolve;
  });
  function inTurn(task) {
    const result = turn.then(task);
    turn = result.catch(() => {});
    return result;
  }

  async function run(reads, change) {
    let result;
    let writes = [];
    await db.transact(reads, (data) => {
      const tx = transaction(reads, data);
      result = change(tx);
      writes = tx.writes();
      return writes;
    });
    return { result, writes };
  }

  function perform(op) {
    pending = [...pending, op];
    refresh();
    return inTurn(async () => {
      try {
        const { result, writes } = await run(op.reads, op.change);
        pending = pending.filter((o) => o !== op);
        saved = writeInto({ ...saved }, saved, writes);
        if (writes.length && WRITE_ERRORS.includes(status.error?.code)) status = { ...status, error: null };
        refresh();
        if (writes.length && !temporary) channel?.postMessage(writes.map(({ store, key }) => [store, key]));
        return result;
      } catch (err) {
        pending = pending.filter((o) => o !== op);
        refresh();
        if (err instanceof StoreError) throw err;
        const code = codeOf(err);
        // Not retried: the screen has gone back to how it was, so the owner may have done it again.
        setError(code);
        throw new StoreError(MESSAGES[code], code);
      }
    });
  }

  // Entries that haven't changed keep their identity, so screens don't redraw for nothing.
  const fresher = (old, now) => (old && old.rev === now.rev && old.synced === now.synced ? old : now);

  async function read(reads) {
    let data;
    await db.transact(reads, (d) => {
      data = d;
      return [];
    });
    const next = { ...saved };
    for (const [store, key] of reads) {
      const map = key === undefined ? new Map() : next[store] === saved[store] ? new Map(saved[store]) : next[store];
      for (const [k, value] of key === undefined ? data[store] : [[key, data[store].get(key)]]) {
        if (value === undefined) map.delete(k);
        else map.set(k, fresher(saved[store].get(k), value));
      }
      next[store] = map;
    }
    saved = next;
  }

  /** Picks up what another tab saved. */
  const reload = (reads) =>
    inTurn(async () => {
      if (!db || temporary) return;
      await read(reads);
      refresh();
    }).catch(() => {});

  const openReal = () => open({ onBlocked: () => setError('blocked'), onOutdated: () => setError('outdated') });

  async function load() {
    const again = () => inTurn(load);
    // Not being able to prepare shouldn't hide the cards that are already there.
    const prepared = await prepare(run).then(() => true, () => false);
    try {
      await read(everything);
      loaded = true;
      if (!prepared && !temporary) setError('prepare', again);
      else if (['read', 'prepare'].includes(status.error?.code)) setStatus({ error: null });
    } catch {
      setError('read', again);
    }
    refresh();
  }

  // The real database opened after all: carry over what was done in memory meanwhile.
  async function leaveMemory() {
    const memory = db;
    const held = saved;
    try {
      db = await openReal();
      await prepare(run);
      await run(everything, (tx) => carryOver(tx, held));
    } catch {
      db = memory;
      setError('unavailable', () => inTurn(leaveMemory));
      return;
    }
    temporary = false;
    setStatus({ error: null });
    await load();
  }

  async function begin() {
    try {
      db = await openReal();
      if (status.error?.code === 'blocked') setStatus({ error: null });
    } catch (err) {
      db = memoryDb();
      temporary = true;
      setError(err.code === 'outdated' ? 'outdated' : 'unavailable', () => inTurn(leaveMemory));
    }
    await load();
    setStatus({ ready: true });
    opened();
  }

  let starting = null;
  if (channel) channel.onmessage = (event) => reload(event.data);

  return {
    start: () => (starting ||= begin()),
    /** change(tx) -> result. Resolves once it is safely stored; rejects with a StoreError. It may run more than once. */
    mutate: (reads, change) => perform({ reads, change }),
    reload,
    /** Tries again to read what's saved. */
    load: () => inTurn(load),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** What screens show, including changes still being saved. */
    map: (store) => view[store],
    /** Only what is safely stored. */
    saved: (store) => saved[store],
    status: () => status,
    setStatus,
    /** True when the real database is open and was read, so what's in memory can be trusted. */
    trusted: () => loaded && !temporary,
    close: () => db?.close(),
  };
}
