// Every kind of database has to behave the same way, so they all take the same tests.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { openDb } from '../src/store/db';
import { memoryDb } from '../src/store/memory';
import { sqliteDb } from '../src/store/sqlite';

// Just enough of expo-sqlite, over Node's own SQLite.
function expoSqlite(file) {
  const db = new DatabaseSync(file);
  const reply = (work) => new Promise((resolve, reject) => setImmediate(() => {
    try {
      resolve(work());
    } catch (err) {
      reject(err);
    }
  }));
  return {
    execAsync: (sql) => reply(() => db.exec(sql)),
    runAsync: (sql, params) => reply(() => db.prepare(sql).run(...params)),
    getAllAsync: (sql, params) => reply(() => db.prepare(sql).all(...params)),
    closeAsync: async () => db.close(),
  };
}

let dir;
let shared;
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  dir = mkdtempSync(join(tmpdir(), 'store-'));
  shared = new Map();
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

const kinds = {
  memory: async () => memoryDb(shared),
  IndexedDB: () => openDb(),
  SQLite: async () => sqliteDb(expoSqlite(join(dir, 'cards.db'))),
};

const readAll = async (db, store) => {
  let found;
  await db.transact([[store]], (data) => {
    found = Object.fromEntries(data[store]);
    return [];
  });
  return found;
};
const write = (db, store, key, value) => db.transact([[store, key]], () => [{ store, key, value }]);

describe.each(Object.entries(kinds))('%s', (kind, open) => {
  test('keeps what is written, per store, after reopening', async () => {
    const db = await open();
    await write(db, 'records', 'a', { name: 'Pikachu é “x”', list: [1, null] });
    await write(db, 'meta', 'a', { value: 'x' });
    await db.close();
    const again = await open();
    expect(await readAll(again, 'records')).toEqual({ a: { name: 'Pikachu é “x”', list: [1, null] } });
    expect(await readAll(again, 'meta')).toEqual({ a: { value: 'x' } });
    await write(again, 'meta', 'a', null);
    expect(await readAll(again, 'meta')).toEqual({});
    await again.close();
  });

  test('gives a change only the entries it asked for', async () => {
    const db = await open();
    await write(db, 'records', 'a', { n: 1 });
    await write(db, 'records', 'b', { n: 2 });
    await db.transact([['records', 'b'], ['records', 'missing'], ['meta']], (data) => {
      expect([...data.records]).toEqual([['b', { n: 2 }]]);
      expect(data.meta.size).toBe(0);
      return [];
    });
    await db.close();
  });

  test('never loses an update when many run at once', async () => {
    const db = await open();
    const add = () => db.transact([['records', 'n']], ({ records }) => [{ store: 'records', key: 'n', value: { n: (records.get('n')?.n || 0) + 1 } }]);
    await Promise.all(Array.from({ length: 50 }, add));
    expect(await readAll(db, 'records')).toEqual({ n: { n: 50 } });
    await db.close();
  });

  test('writes all of a change or none of it', async () => {
    const db = await open();
    await write(db, 'records', 'a', { n: 1 });
    const circular = {};
    circular.self = circular; // can't be stored as JSON
    const bad = kind === 'IndexedDB' ? { fn: () => {} } : circular; // can't be cloned
    const change = db.transact([['records', 'a'], ['records', 'b'], ['records', 'c']], () => [
      { store: 'records', key: 'a', value: { n: 2 } },
      { store: 'records', key: 'b', value: { n: 2 } },
      { store: 'records', key: 'c', value: bad },
    ]);
    await expect(change).rejects.toThrow();
    await expect(db.transact([['records', 'a']], () => { throw new Error('changed my mind'); })).rejects.toThrow('changed my mind');
    expect(await readAll(db, 'records')).toEqual({ a: { n: 1 } });
    await write(db, 'records', 'd', { n: 4 }); // and it still works afterwards
    expect(Object.keys(await readAll(db, 'records'))).toEqual(['a', 'd']);
    await db.close();
  });

  test('handles thousands of entries at once', async () => {
    const db = await open();
    const keys = Array.from({ length: 3000 }, (_, i) => `k${i}`);
    await db.transact(keys.map((k) => ['records', k]), () => keys.map((key, n) => ({ store: 'records', key, value: { n } })));
    expect(Object.keys(await readAll(db, 'records'))).toHaveLength(3000);
    await db.transact(keys.map((k) => ['records', k]), ({ records }) => {
      expect(records.size).toBe(3000);
      return [];
    });
    await db.close();
  });
});

describe('SQLite', () => {
  test('being killed half way through a save leaves the last complete one', async () => {
    const file = join(dir, 'killed.db');
    const db = await sqliteDb(expoSqlite(file));
    await write(db, 'records', 'a', { n: 1 });
    await db.close();
    // The app dies between the writes and the commit.
    const dying = new DatabaseSync(file);
    dying.exec('BEGIN IMMEDIATE');
    dying.prepare("UPDATE entries SET value = '{\"n\":2}' WHERE key = 'a'").run();
    dying.close();
    const after = await sqliteDb(expoSqlite(file));
    expect(await readAll(after, 'records')).toEqual({ a: { n: 1 } });
    await after.close();
  });
});

describe('IndexedDB', () => {
  test('two tabs can change the same entry at once', async () => {
    const [one, two] = [await openDb(), await openDb()];
    const add = (db) => db.transact([['records', 'n']], ({ records }) => [{ store: 'records', key: 'n', value: { n: (records.get('n')?.n || 0) + 1 } }]);
    await Promise.all(Array.from({ length: 40 }, (_, i) => add(i % 2 ? one : two)));
    expect(await readAll(one, 'records')).toEqual({ n: { n: 40 } });
  });

  test('being killed half way through a save leaves the last complete one', async () => {
    const db = await openDb();
    await write(db, 'records', 'a', { n: 1 });
    const raw = await new Promise((resolve) => {
      const request = indexedDB.open('pokey-fire');
      request.onsuccess = () => resolve(request.result);
    });
    const tx = raw.transaction(['records'], 'readwrite');
    tx.objectStore('records').put({ n: 2 }, 'a');
    tx.abort(); // what the browser does when the page goes away
    expect(await readAll(db, 'records')).toEqual({ a: { n: 1 } });
  });

  test('opens a new connection when the browser drops the old one', async () => {
    let connection;
    const real = indexedDB.open.bind(indexedDB);
    indexedDB.open = (...args) => {
      const request = real(...args);
      request.addEventListener('success', () => {
        connection = request.result;
      });
      return request;
    };
    const db = await openDb();
    await write(db, 'records', 'a', { n: 1 });
    connection.close();
    expect(await readAll(db, 'records')).toEqual({ a: { n: 1 } });
  });

  test('gives way to a newer version, and says so', async () => {
    const onOutdated = vi.fn();
    const old = await openDb({ onOutdated });
    const newer = await openDb({ version: 2 });
    expect(onOutdated).toHaveBeenCalledOnce();
    await expect(write(old, 'records', 'a', { n: 1 })).rejects.toMatchObject({ code: 'outdated' });
    await expect(openDb()).rejects.toMatchObject({ code: 'outdated' });
    newer.close();
  });

  test('waits for a tab that won’t let go, and carries on when it does', async () => {
    const stubborn = await new Promise((resolve) => {
      const request = indexedDB.open('pokey-fire', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('records');
      request.onsuccess = () => resolve(request.result);
    });
    const onBlocked = vi.fn(() => setTimeout(() => stubborn.close(), 20));
    const db = await openDb({ version: 2, onBlocked, timeout: 10 });
    expect(onBlocked).toHaveBeenCalledOnce();
    await write(db, 'meta', 'a', { value: 1 });
  });

  test('gives up when the browser never answers, or refuses', async () => {
    indexedDB.open = () => ({});
    await expect(openDb({ timeout: 10 })).rejects.toMatchObject({ code: 'unavailable' });
    indexedDB.open = () => {
      throw new DOMException('no', 'SecurityError');
    };
    await expect(openDb()).rejects.toMatchObject({ code: 'unavailable' });
  });
});
