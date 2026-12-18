// The database interface (see memory.js) over SQLite. `sql` is an expo-sqlite database.

const IN_CHUNK = 400; // SQLite allows a limited number of ? in one statement

export async function sqliteDb(sql) {
  await sql.execAsync('PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS entries (store TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (store, key)) WITHOUT ROWID;');

  async function read(reads) {
    const data = {};
    const keys = {};
    for (const [store, key] of reads) {
      data[store] ||= new Map();
      if (key === undefined) keys[store] = null;
      else if (keys[store] !== null) (keys[store] ||= new Set()).add(key);
    }
    for (const [store, wanted] of Object.entries(keys)) {
      const keep = (rows) => rows.forEach((row) => data[store].set(row.key, JSON.parse(row.value)));
      if (!wanted) {
        keep(await sql.getAllAsync('SELECT key, value FROM entries WHERE store = ?', [store]));
        continue;
      }
      const list = [...wanted];
      for (let i = 0; i < list.length; i += IN_CHUNK) {
        const chunk = list.slice(i, i + IN_CHUNK);
        keep(await sql.getAllAsync(`SELECT key, value FROM entries WHERE store = ? AND key IN (${chunk.map(() => '?').join(',')})`, [store, ...chunk]));
      }
    }
    return data;
  }

  async function run(reads, fn) {
    await sql.execAsync('BEGIN IMMEDIATE');
    try {
      for (const { store, key, value } of fn(await read(reads))) {
        if (value === null) await sql.runAsync('DELETE FROM entries WHERE store = ? AND key = ?', [store, key]);
        else await sql.runAsync('INSERT INTO entries (store, key, value) VALUES (?, ?, ?) ON CONFLICT (store, key) DO UPDATE SET value = excluded.value', [store, key, JSON.stringify(value)]);
      }
      await sql.execAsync('COMMIT');
    } catch (err) {
      await sql.execAsync('ROLLBACK').catch(() => {});
      throw err;
    }
  }

  // One connection can only be in one transaction, so they take turns.
  let turn = Promise.resolve();
  return {
    transact(reads, fn) {
      const result = turn.then(() => run(reads, fn));
      turn = result.catch(() => {});
      return result;
    },
    close: () => sql.closeAsync(),
  };
}
