// The services Cloudflare provides in production, on Node's built-in SQLite instead. Used by the
// development server (files in .data/) and by tests (in memory). `open(name)` gives a database.
import { Budget, budgetLimits } from '../budget.js';
import { Vault } from '../vault.js';
import { blobStore } from './blobs.js';

/** What Vault and Budget store into: the same three calls a Durable Object's storage offers. */
export function sqliteStorage(db) {
  const sql = (query, ...params) => db.prepare(query).all(...params);
  return {
    sql,
    transaction(work) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = work();
        db.exec('COMMIT');
        return result;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    async clear() {
      for (const { name } of sql("SELECT name FROM sqlite_master WHERE type = 'table'")) db.exec(`DROP TABLE "${name}"`);
    },
  };
}

function sqliteKv(db) {
  db.exec('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value BLOB NOT NULL, expires INTEGER)');
  const read = (key) => db.prepare('SELECT value FROM kv WHERE key = ? AND (expires IS NULL OR expires > ?)').get(key, Date.now())?.value ?? null;
  const put = async (key, value, { ttl } = {}) => {
    db.prepare('INSERT OR REPLACE INTO kv (key, value, expires) VALUES (?, ?, ?)').run(key, value, ttl ? Date.now() + ttl * 1000 : null);
  };
  return {
    async get(key) {
      const value = read(key);
      return value instanceof Uint8Array ? new TextDecoder().decode(value) : value;
    },
    async getBytes(key) {
      const value = read(key);
      return typeof value === 'string' ? new TextEncoder().encode(value) : value;
    },
    put,
    putBytes: put,
    async delete(key) {
      db.prepare('DELETE FROM kv WHERE key = ?').run(key);
    },
  };
}

export function localServices({ open, vars, asset }) {
  const main = open('main');
  const db = async (sql, ...params) => main.prepare(sql).all(...params);
  const vaults = new Map();
  return {
    kv: sqliteKv(main),
    db,
    blobs: blobStore(db),
    vault(id) {
      if (!vaults.has(id)) vaults.set(id, new Vault(sqliteStorage(open(`vault-${id}`))));
      return vaults.get(id);
    },
    budget: new Budget(sqliteStorage(open('budget')), budgetLimits(vars)),
    // Nothing is sent from here: the link and code are in the terminal.
    mail: async ({ to, text }) => console.log(`\nEmail to ${to}:\n${text}\n`),
    asset,
    vars,
    limit: async () => true,
    waitUntil: (promise) => void promise.catch((err) => console.error('background work failed', err)),
  };
}
