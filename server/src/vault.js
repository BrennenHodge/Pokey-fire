// One person's backup: their collection, synced from every device that holds one of its tokens.
// Runs as a Durable Object in production, so only one request touches a vault at a time.
//
// Every stored change gets the next number in the vault's sequence. A device sends what it changed
// plus the last number it saw (`since`), and gets back everything numbered after that.
// Methods report problems as { error } rather than throwing, because errors lose their type on the
// way out of a Durable Object: 'unknown' (no such vault), 'wrong-token', 'full' or 'too-many-passkeys'.
import { mergeMeta, mergeRecords, stableText } from '../../shared/merge.js';
import { randomId, sameHash, sha256 } from './secrets.js';

const MAX_RECORDS = 20_000;
const MAX_RECORD_BYTES = 4096;
const MAX_META_KEYS = 20;
const MAX_META_BYTES = 8 * 1024;
const MAX_DEVICES = 50;
const MAX_TOKENS = 50;
const MAX_PASSKEYS = 10;
const PAGE_RECORDS = 500;

const SCHEMA = [
  'CREATE TABLE tokens (n INTEGER PRIMARY KEY, hash TEXT NOT NULL)',
  'CREATE TABLE records (id TEXT PRIMARY KEY, seq INTEGER NOT NULL, data TEXT NOT NULL)',
  'CREATE INDEX records_by_seq ON records (seq)',
  'CREATE TABLE meta (id TEXT PRIMARY KEY, seq INTEGER NOT NULL, data TEXT NOT NULL)',
  'CREATE TABLE passkeys (id TEXT PRIMARY KEY, public_key BLOB NOT NULL, counter INTEGER NOT NULL, transports TEXT NOT NULL)',
];

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isKey = (key) => /^[A-Za-z0-9][\w.:|-]{0,119}$/.test(key);
const size = (value) => new TextEncoder().encode(stableText(value)).length;

// Plain data only, at most a few levels deep.
function isData(value, depth = 3) {
  if (value === null || ['string', 'boolean'].includes(typeof value) || Number.isFinite(value)) return true;
  if (depth === 0) return false;
  if (Array.isArray(value)) return value.every((v) => isData(v, depth - 1));
  return isObject(value) && Object.entries(value).every(([key, v]) => isKey(key) && isData(v, depth - 1));
}

const isCount = ([device, count]) => isKey(device) && isObject(count) && Number.isSafeInteger(count.n) && Number.isSafeInteger(count.v) && count.v >= 0;

/** A record with only the parts we store, or null if it isn't one. */
function cleanRecord(raw) {
  if (!isObject(raw) || typeof raw.id !== 'string' || !raw.id || raw.id.length > 200) return null;
  const { id, fields, updatedAt, edited = {}, priceAt } = raw;
  if (!isObject(fields) || !isData(fields) || !Number.isFinite(updatedAt) || !isObject(raw.counts)) return null;
  if (!isObject(edited) || !Object.entries(edited).every(([key, at]) => isKey(key) && Number.isFinite(at))) return null;
  const counts = Object.entries(raw.counts);
  if (counts.length > MAX_DEVICES || !counts.every(isCount)) return null;
  const record = {
    id,
    fields,
    updatedAt,
    ...(Object.keys(edited).length ? { edited } : {}),
    priceAt: Number.isFinite(priceAt) ? priceAt : 0,
    counts: Object.fromEntries(counts.map(([device, { n, v }]) => [device, { n, v }])),
  };
  return size(record) <= MAX_RECORD_BYTES ? record : null;
}

function cleanMeta(key, raw) {
  if (!isKey(key) || !isObject(raw) || !isData(raw.value) || !Number.isFinite(raw.updatedAt)) return null;
  const entry = { value: raw.value, updatedAt: raw.updatedAt };
  return size(entry) <= MAX_META_BYTES ? entry : null;
}

export class Vault {
  constructor(storage) {
    this.storage = storage;
  }

  // Asking about a vault that doesn't exist must not create anything.
  #exists() {
    return this.storage.sql("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'tokens'").length > 0;
  }

  async #refusal(token) {
    const hash = await sha256(String(token));
    if (!this.#exists()) return { error: 'unknown' };
    let known = false;
    for (const row of this.storage.sql('SELECT hash FROM tokens')) known = sameHash(row.hash, hash) || known;
    return known ? null : { error: 'wrong-token' };
  }

  // Always keeps the first token (the owner's recovery code) and the newest ones.
  #saveToken(hash) {
    const { sql } = this.storage;
    sql('INSERT INTO tokens (hash) VALUES (?)', hash);
    sql('DELETE FROM tokens WHERE n > 1 AND n <= (SELECT MAX(n) FROM tokens) - ?', MAX_TOKENS);
  }

  #seq() {
    return this.storage.sql('SELECT MAX(COALESCE((SELECT MAX(seq) FROM records), 0), COALESCE((SELECT MAX(seq) FROM meta), 0)) AS seq')[0].seq;
  }

  /** Sets up a new vault and returns its first token. */
  async create() {
    const token = randomId(32);
    const hash = await sha256(token);
    this.storage.transaction(() => {
      for (const statement of SCHEMA) this.storage.sql(statement);
      this.#saveToken(hash);
    });
    return { token };
  }

  /** Whether a token opens this vault: null, or why not. */
  async check(token) {
    return this.#refusal(token);
  }

  async sync({ token, since = 0, records = [], meta = {} }) {
    const refused = await this.#refusal(token);
    if (refused) return refused;
    const from = Number.isSafeInteger(since) && since > 0 ? since : 0;
    // Anything that isn't valid is left out and listed, so it can't hold up the rest.
    const rejected = [];
    const entries = Object.entries(meta).map(([key, raw]) => [key, cleanMeta(key, raw)]);
    for (const [key, entry] of entries) if (!entry) rejected.push(key.slice(0, 200));
    const valid = records.map((raw) => {
      const record = cleanRecord(raw);
      if (!record) rejected.push(String(raw?.id).slice(0, 200));
      return record;
    });
    return this.storage.transaction(() => {
      if (!this.#saveAll('records', MAX_RECORDS, valid.filter(Boolean).map((record) => [record.id, record]), mergeRecords)) return { error: 'full' };
      if (!this.#saveAll('meta', MAX_META_KEYS, entries.filter(([, entry]) => entry), mergeMeta)) return { error: 'full' };
      const sent = new Map(valid.filter(Boolean).map((record) => [record.id, stableText(record)]));
      return { ...this.#changesSince(from, sent), rejected };
    });
  }

  // Merges into what's stored and numbers whatever that changed. False, saving nothing, if there's no room.
  #saveAll(table, max, entries, merge) {
    const { sql } = this.storage;
    let room = max - sql(`SELECT COUNT(*) AS total FROM ${table}`)[0].total;
    const changed = new Map();
    for (const [id, incoming] of entries) {
      const before = changed.get(id) ?? sql(`SELECT data FROM ${table} WHERE id = ?`, id)[0]?.data;
      const after = stableText(merge(before ? JSON.parse(before) : incoming, incoming));
      if (!before && --room < 0) return false;
      if (after !== before) changed.set(id, after);
    }
    let seq = this.#seq();
    for (const [id, data] of changed) {
      sql(`INSERT INTO ${table} VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET seq = excluded.seq, data = excluded.data`, id, ++seq, data);
    }
    return true;
  }

  // One page of changes. When there are more, `seq` stops at the end of this page and the device
  // asks again from there. What the device just sent isn't sent straight back.
  #changesSince(since, sent) {
    const { sql } = this.storage;
    const rows = sql('SELECT id, seq, data FROM records WHERE seq > ? ORDER BY seq LIMIT ?', since, PAGE_RECORDS + 1);
    const more = rows.length > PAGE_RECORDS;
    const page = rows.slice(0, PAGE_RECORDS);
    const seq = more ? page.at(-1).seq : this.#seq();
    const meta = sql('SELECT id, data FROM meta WHERE seq > ? AND seq <= ?', since, seq);
    return {
      seq,
      more,
      records: page.filter((row) => sent.get(row.id) !== row.data).map((row) => JSON.parse(row.data)),
      meta: Object.fromEntries(meta.map((row) => [row.id, JSON.parse(row.data)])),
    };
  }

  /** Deletes everything. Returns the passkeys that opened it, so their links here can go too. */
  async destroy({ token }) {
    const refused = await this.#refusal(token);
    if (refused) return refused;
    const passkeys = this.storage.sql('SELECT id FROM passkeys').map((row) => row.id);
    await this.storage.clear();
    return { passkeys };
  }

  async addPasskey({ token, id, publicKey, counter, transports }) {
    const refused = await this.#refusal(token);
    if (refused) return refused;
    const others = this.storage.sql('SELECT COUNT(*) AS total FROM passkeys WHERE id != ?', id)[0].total;
    if (others >= MAX_PASSKEYS) return { error: 'too-many-passkeys' };
    this.storage.sql('INSERT OR REPLACE INTO passkeys VALUES (?, ?, ?, ?)', id, publicKey, counter, JSON.stringify(transports));
    return {};
  }

  /** What's needed to check a passkey's signature, or null. */
  async passkey(id) {
    const [row] = this.#exists() ? this.storage.sql('SELECT public_key, counter, transports FROM passkeys WHERE id = ?', id) : [];
    return row ? { id, publicKey: new Uint8Array(row.public_key), counter: row.counter, transports: JSON.parse(row.transports) } : null;
  }

  /** A new token for another device. Only call once the person has proved the vault is theirs. */
  async addToken({ passkeyId = null, counter = 0 }) {
    const token = randomId(32);
    const hash = await sha256(token);
    if (!this.#exists()) return { error: 'unknown' };
    this.storage.transaction(() => {
      this.storage.sql('UPDATE passkeys SET counter = ? WHERE id = ?', counter, passkeyId);
      this.#saveToken(hash);
    });
    return { token };
  }
}
