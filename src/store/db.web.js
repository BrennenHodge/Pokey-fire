// The database interface (see memory.js) over the browser's IndexedDB.
import { STORES } from './memory';

const NAME = 'pokey-fire';
const VERSION = 1;
// Safari can leave an open request hanging forever.
const OPEN_TIMEOUT_MS = 8000;

const problem = (code, cause) => Object.assign(new Error(`IndexedDB: ${code}`, { cause }), { code });

function connect({ name, version, timeout, onBlocked }) {
  return new Promise((resolve, reject) => {
    let timer;
    let late = false;
    const fail = (err) => {
      late = true;
      clearTimeout(timer);
      reject(err);
    };
    const wait = () => {
      timer = setTimeout(() => fail(problem('unavailable')), timeout);
    };
    let request;
    try {
      request = indexedDB.open(name, version);
    } catch (err) {
      reject(problem('unavailable', err));
      return;
    }
    wait();
    request.onupgradeneeded = () => {
      for (const store of STORES) if (!request.result.objectStoreNames.contains(store)) request.result.createObjectStore(store);
    };
    // Another tab has an older version open. It is told to let go, so this normally clears up by itself.
    request.onblocked = () => {
      clearTimeout(timer);
      onBlocked?.();
    };
    request.onerror = () => fail(problem(request.error?.name === 'VersionError' ? 'outdated' : 'unavailable', request.error));
    request.onsuccess = () => {
      clearTimeout(timer);
      if (late) request.result.close();
      else resolve(request.result);
    };
  });
}

/** onBlocked: waiting for another tab to close. onOutdated: a newer version of the app is open in another tab. */
export async function openDb({ name = NAME, version = VERSION, timeout = OPEN_TIMEOUT_MS, onBlocked, onOutdated } = {}) {
  let db = null;
  let closed = false;

  async function open() {
    db = await connect({ name, version, timeout, onBlocked });
    db.onversionchange = () => {
      db?.close();
      db = null;
      closed = true;
      onOutdated?.();
    };
    // Safari drops the connection now and then. The next transaction opens a new one.
    db.onclose = () => {
      db = null;
    };
  }

  function run(reads, fn) {
    return new Promise((resolve, reject) => {
      const names = [...new Set(reads.map(([store]) => store))];
      const tx = db.transaction(names, 'readwrite', { durability: 'strict' });
      const data = Object.fromEntries(names.map((store) => [store, new Map()]));
      let failure = null;
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(failure || tx.error || problem('aborted'));

      let waiting = reads.length;
      const done = () => {
        if (--waiting) return;
        try {
          for (const { store, key, value } of fn(data)) {
            if (value === null) tx.objectStore(store).delete(key);
            else tx.objectStore(store).put(value, key);
          }
        } catch (err) {
          failure = err;
          tx.abort();
        }
      };
      for (const [store, key] of reads) {
        const source = tx.objectStore(store);
        if (key !== undefined) {
          const request = source.get(key);
          request.onsuccess = () => {
            if (request.result !== undefined) data[store].set(key, request.result);
            done();
          };
        } else {
          const keys = source.getAllKeys();
          const values = source.getAll();
          values.onsuccess = () => {
            keys.result.forEach((k, i) => data[store].set(k, values.result[i]));
            done();
          };
        }
      }
    });
  }

  await open();
  return {
    async transact(reads, fn) {
      if (closed) throw problem('outdated');
      if (!db) await open();
      try {
        return await run(reads, fn);
      } catch (err) {
        // A lost connection. Nothing was written, so it's safe to go again.
        if (closed || !['InvalidStateError', 'UnknownError'].includes(err.name)) throw err;
        await open();
        return run(reads, fn);
      }
    },
    close() {
      closed = true;
      db?.close();
      db = null;
    },
  };
}
