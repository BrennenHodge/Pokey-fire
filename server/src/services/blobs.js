// Named text values in one SQL table: D1 in production, SQLite locally. `query` runs one
// statement and resolves to its rows. The table is made the first time it turns out to be missing.
const CREATE = 'CREATE TABLE IF NOT EXISTS blobs (key TEXT PRIMARY KEY, value TEXT NOT NULL)';

// D1 refuses rows over 2 MB.
const MAX_BYTES = 1.8 * 1024 * 1024;

export function blobStore(query) {
  async function run(sql, ...params) {
    try {
      return await query(sql, ...params);
    } catch (err) {
      if (!/no such table/i.test(err.message)) throw err;
      await query(CREATE);
      return query(sql, ...params);
    }
  }
  return {
    get: async (key) => (await run('SELECT value FROM blobs WHERE key = ?', key))[0]?.value ?? null,
    async put(key, value) {
      const bytes = new TextEncoder().encode(value).length;
      if (bytes > MAX_BYTES) throw new Error(`The value for ${key} is too large (${bytes} bytes).`);
      await run('INSERT INTO blobs (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, value);
    },
    async delete(key) {
      await run('DELETE FROM blobs WHERE key = ?', key);
    },
    list: async (prefix) => (await run('SELECT key FROM blobs WHERE key >= ? AND key < ? ORDER BY key', prefix, `${prefix}\u{10ffff}`)).map((row) => row.key),
  };
}
