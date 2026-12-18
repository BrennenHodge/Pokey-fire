// The database interface, kept in memory: used by tests, and when the browser won't store anything.
//
//   transact(reads, fn) -> Promise
//     reads  [[store, key], ...] to read those entries, or [store] to read everything in one
//     fn     gets { [store]: Map(key -> value) } and returns [{ store, key, value }] to write
//            (value null deletes). It must not be async. If it throws, nothing is written.
//   close()
//
// Reading, fn and writing are one atomic step: no other tab can write in between, and after a
// crash either all of the writes are there or none are.

export const STORES = ['records', 'meta', 'scans', 'images'];

export function memoryDb(initial = new Map()) {
  const texts = initial; // "store key" -> JSON, so callers never share objects with the database
  return {
    async transact(reads, fn) {
      const data = {};
      for (const [store, key] of reads) {
        data[store] ||= new Map();
        if (key !== undefined) {
          const text = texts.get(`${store} ${key}`);
          if (text) data[store].set(key, JSON.parse(text));
        } else {
          for (const [name, text] of texts) if (name.startsWith(`${store} `)) data[store].set(name.slice(store.length + 1), JSON.parse(text));
        }
      }
      const writes = fn(data).map(({ store, key, value }) => [`${store} ${key}`, value === null ? null : JSON.stringify(value)]);
      for (const [name, text] of writes) {
        if (text === null) texts.delete(name);
        else texts.set(name, text);
      }
    },
    close() {},
  };
}
