// Answers kept in memory. Every visitor shares a finished answer, but a lookup under way is shared only
// within one `services`: on Cloudflare that is one visitor's request, and when a visitor leaves, what
// their request was waiting for may never arrive.

const RETRY_MS = 60 * 1000;

/** once(services, key, load) runs an async `load` unless the same lookup is already under way. */
export function sharedLookups() {
  const underWay = new WeakMap(); // services -> Map(key -> promise)
  return (services, key, load) => {
    const mine = underWay.get(services) || new Map();
    underWay.set(services, mine);
    if (!mine.has(key)) mine.set(key, load().finally(() => mine.delete(key)));
    return mine.get(key);
  };
}

/** Keeps the most recently used entries, and goes on answering with the last good one while a source is down. */
export function boundedCache({ max, ttl }) {
  const entries = new Map(); // key -> { value, at }
  const once = sharedLookups();
  const save = (key, entry) => {
    entries.delete(key);
    entries.set(key, entry);
    while (entries.size > max) entries.delete(entries.keys().next().value);
  };
  return {
    clear: () => entries.clear(),
    async get(services, key, load) {
      const entry = entries.get(key);
      if (entry) save(key, entry);
      if (entry && Date.now() - entry.at < ttl) return entry.value;
      return once(services, key, async () => {
        try {
          const value = await load();
          save(key, { value, at: Date.now() });
          return value;
        } catch (err) {
          if (!entry) throw err;
          console.error('using an older copy', err.message);
          entry.at = Date.now() - ttl + RETRY_MS;
          return entry.value;
        }
      });
    },
  };
}
