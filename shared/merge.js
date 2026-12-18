// How two copies of the same saved card become one. Used by the app (two tabs, two phones)
// and by the backup server, so both always reach the same answer in whatever order they sync.
//
// Record: { id, fields, updatedAt, edited?: { [field]: time }, priceAt, counts: { [device]: { n, v } } }   (times in ms)
//
// Each field keeps its latest value: `edited` says when the owner changed it, and `updatedAt` is the
// time of those that aren't in there. Price fields go together, by `priceAt`.
//
// Copies are counted per device so that nothing added anywhere is ever lost. For each device,
// n is how many of the copies it added are still owned and v is how many copies were ever added
// or removed. So added = (v + n) / 2 and removed = (v - n) / 2; both only ever grow. Only the
// device itself raises "added", and a device only removes copies it has seen. That makes
// "higher of each" a safe merge: removing the same copy on two phones removes it once, and a
// copy added on a third phone in the meantime survives.

// What a price update is allowed to change. The variant is here because a price update is what
// replaces an old variant key with its new one.
export const PRICE_FIELDS = ['marketPrice', 'previousPrice', 'priceSource', 'priceBasis', 'priceEstimate', 'priceAsOf', 'variant', 'variantLabel', 'finish'];

const whole = (x) => (Number.isFinite(x) ? Math.max(0, Math.floor(x)) : 0);
const time = (x) => (Number.isFinite(x) ? x : 0);
const added = (c) => whole((time(c?.v) + time(c?.n)) / 2);
const removed = (c) => whole((time(c?.v) - time(c?.n)) / 2);
const count = (a, r) => ({ n: a - r, v: a + r });

/** JSON with sorted keys, so the same data is always the same text. */
export function stableText(value) {
  if (Array.isArray(value)) return `[${value.map((x) => stableText(x ?? null)).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableText(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

const weight = (value) => (value === undefined ? 0 : value === null ? 1 : 2);

/** The later of two [time, value] pairs. At the same time, anything rather than nothing, or else whichever's text is greater. */
function later(a, b) {
  if (a[0] !== b[0]) return a[0] > b[0] ? a : b;
  if (weight(a[1]) !== weight(b[1])) return weight(a[1]) > weight(b[1]) ? a : b;
  return stableText(a[1]) >= stableText(b[1]) ? a : b;
}

function split(fields) {
  const own = {};
  const price = {};
  for (const [key, value] of Object.entries(fields || {})) (PRICE_FIELDS.includes(key) ? price : own)[key] = value;
  return { own, price };
}

/** When a field was last changed. */
export const editedAt = (record, key) => Math.max(time(record.updatedAt), time(record.edited?.[key]));

/** Sets fields. Those that change count as edited `at`, or just after their last edit if some device's clock was wrong. */
export function editRecord(record, patch, at) {
  const changed = Object.keys(patch).filter((key) => stableText(patch[key]) !== stableText(record.fields[key]));
  if (!changed.length) return record;
  const edited = { ...record.edited };
  for (const key of changed) if (!PRICE_FIELDS.includes(key)) edited[key] = Math.max(at, editedAt(record, key) + 1);
  return { ...record, fields: { ...record.fields, ...patch }, edited };
}

export function mergeRecords(a, b) {
  if (!a || !b) return a || b;
  const [fa, fb] = [split(a.fields), split(b.fields)];
  const updatedAt = Math.max(time(a.updatedAt), time(b.updatedAt));
  const own = {};
  const edited = {};
  for (const key of new Set([...Object.keys(fa.own), ...Object.keys(fb.own)])) {
    const [at, value] = later([editedAt(a, key), fa.own[key]], [editedAt(b, key), fb.own[key]]);
    if (value !== undefined) own[key] = value;
    if (at > updatedAt) edited[key] = at;
  }
  const [priceAt, price] = later([time(a.priceAt), fa.price], [time(b.priceAt), fb.price]);
  const counts = {};
  for (const device of new Set([...Object.keys(a.counts || {}), ...Object.keys(b.counts || {})])) {
    const [x, y] = [a.counts?.[device], b.counts?.[device]];
    counts[device] = count(Math.max(added(x), added(y)), Math.max(removed(x), removed(y)));
  }
  return { id: a.id, fields: { ...own, ...price }, updatedAt, ...(Object.keys(edited).length ? { edited } : {}), priceAt, counts };
}

/** Settings and alerts: { value, updatedAt }, the later one wins. */
export function mergeMeta(a, b) {
  if (!a || !b) return a || b;
  const [updatedAt, value] = later([time(a.updatedAt), a.value], [time(b.updatedAt), b.value]);
  return { value, updatedAt };
}

/** How many copies a device ever added. */
export const addedBy = (record, device) => added(record?.counts?.[device]);

export const quantityOf = (record) => Math.max(0, Object.values(record?.counts || {}).reduce((sum, c) => sum + added(c) - removed(c), 0));

export function addCopies(record, device, copies) {
  const mine = record.counts?.[device];
  return { ...record, counts: { ...record.counts, [device]: count(added(mine) + copies, removed(mine)) } };
}

/** Takes away up to `copies`, starting with the ones this device added. */
export function removeCopies(record, device, copies) {
  const counts = { ...record.counts };
  const order = Object.keys(counts).sort((a, b) => (b === device) - (a === device) || (a < b ? -1 : 1));
  let left = copies;
  for (const key of order) {
    const c = counts[key];
    const take = Math.min(left, Math.max(0, added(c) - removed(c)));
    if (take) counts[key] = count(added(c), removed(c) + take);
    left -= take;
  }
  return { ...record, counts };
}
