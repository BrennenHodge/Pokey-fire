// Shared portfolios: a snapshot of someone's cards and values behind an unguessable link.
// `kv` is services.kv. A link nobody updates for a year expires.
import { randomId, sameHash, sha256 } from './secrets.js';

// Where the catalogue's card pictures come from.
const IMAGE = /^https:\/\/(assets\.tcgdex\.net|tcgplayer-cdn\.tcgplayer\.com)\/[\w./%-]+\.(webp|png|jpg)$/;
const MAX_ITEMS = 2000;
const MAX_POSTER_BYTES = 600 * 1024;
const KEEP = { ttl: 365 * 24 * 60 * 60 };
const GONE = { ttl: 24 * 60 * 60 };
const ID_RE = /^[a-z0-9]{10}$/;
const NOT_SHARED = [404, { error: 'This portfolio link is no longer shared.', code: 'not-shared' }];

// Everything in a snapshot ends up on a public page, so keep it to plain short text.
export const plainText = (value, max) =>
  String(value ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .trim()
    .slice(0, max);

function cleanItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = plainText(raw.name, 80);
  if (!name) return null;
  const price = Number(raw.price);
  const quantity = Math.floor(Number(raw.quantity));
  const image = typeof raw.image === 'string' && IMAGE.test(raw.image) ? raw.image : null;
  const cardId = typeof raw.cardId === 'string' && /^[\w.!?-]{1,40}$/.test(raw.cardId) ? raw.cardId : null;
  return {
    cardId,
    name,
    setName: plainText(raw.setName, 80),
    number: plainText(raw.number, 12),
    rarity: plainText(raw.rarity, 40) || null,
    image,
    variantLabel: plainText(raw.variantLabel, 60),
    approx: raw.approx === true,
    quantity: quantity >= 1 && quantity <= 999 ? quantity : 1,
    price: price > 0 && price < 1e7 ? Math.round(price * 100) / 100 : 0,
  };
}

function cleanSnapshot(body) {
  const name = plainText(body.name, 30) || 'A collector';
  if (!Array.isArray(body.items)) throw new Error('Add at least one card before sharing.');
  if (body.items.length > MAX_ITEMS) throw new Error(`A shared portfolio can hold up to ${MAX_ITEMS} different cards.`);
  const items = body.items.map(cleanItem).filter(Boolean);
  if (!items.length) throw new Error('Add at least one card before sharing.');
  const total = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
  return { name, items, total: Math.round(total * 100) / 100, cards: items.reduce((sum, i) => sum + i.quantity, 0) };
}

// The link preview picture, sent as a JPEG data URL. Optional.
function decodePoster(poster) {
  const m = typeof poster === 'string' ? poster.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/) : null;
  if (!m || m[1].length > MAX_POSTER_BYTES * 1.4) return null;
  let bytes;
  try {
    bytes = Uint8Array.from(atob(m[1]), (ch) => ch.charCodeAt(0));
  } catch {
    return null;
  }
  return isPoster(bytes) && bytes.length <= MAX_POSTER_BYTES ? bytes : null;
}

// Whether a file is a whole JPEG of the size the app makes, so a link can't be used to store anything else.
function isPoster(bytes) {
  const view = new DataView(bytes.buffer);
  const u16 = (at) => (at + 2 <= bytes.length ? view.getUint16(at) : 0);
  if (u16(0) !== 0xffd8 || u16(bytes.length - 2) !== 0xffd9) return false;
  // A JPEG is a list of segments, each with a type and a length; types C0 to C2 say how big the picture is.
  for (let at = 2; bytes[at] === 0xff && u16(at + 2) >= 2; at += 2 + u16(at + 2)) {
    if (bytes[at + 1] >= 0xc0 && bytes[at + 1] <= 0xc2) return u16(at + 5) === 630 && u16(at + 7) === 1200;
  }
  return false;
}

async function load(kv, id) {
  const raw = ID_RE.test(id) ? await kv.get(`portfolio:${id}`) : null;
  const record = raw ? JSON.parse(raw) : null;
  return record && !record.gone ? record : null;
}

const isOwner = async (record, key) => sameHash(record.keyHash, await sha256(String(key ?? '')));

/** Body: { name, items, poster?, id?, key? }. With an id and its key it updates that link. */
export async function save(kv, body) {
  let snapshot;
  try {
    snapshot = cleanSnapshot(body);
  } catch (err) {
    return [400, { error: err.message }];
  }
  const updatedAt = new Date().toISOString();
  let { id, key } = body;
  let createdAt = updatedAt;
  let flagged;
  if (id) {
    const existing = await load(kv, String(id));
    if (!existing) return NOT_SHARED;
    if (!(await isOwner(existing, key))) return [403, { error: 'Only the owner can update this link.', code: 'not-owner' }];
    ({ createdAt, flagged } = existing);
  } else {
    id = randomId(10);
    key = randomId(32);
  }
  const poster = flagged ? null : decodePoster(body.poster);
  if (poster) await kv.putBytes(`poster:${id}`, poster, KEEP);
  else await kv.delete(`poster:${id}`);
  const record = { v: 1, id, ...snapshot, hasPoster: Boolean(poster), flagged, createdAt, updatedAt, keyHash: await sha256(key) };
  await kv.put(`portfolio:${id}`, JSON.stringify(record), KEEP);
  return [200, { id, key, updatedAt }];
}

/** The public view of a portfolio (never includes the owner's key), or null. */
export async function read(kv, id) {
  const record = await load(kv, id);
  if (!record) return null;
  const { keyHash, v, flagged, ...portfolio } = record;
  return portfolio;
}

export async function get(kv, id) {
  const portfolio = await read(kv, id);
  return portfolio ? [200, { portfolio }] : NOT_SHARED;
}

export async function remove(kv, id, key) {
  const record = await load(kv, id);
  if (!record) return NOT_SHARED;
  if (!(await isOwner(record, key))) return [403, { error: 'Only the owner can stop sharing this portfolio.', code: 'not-owner' }];
  // Workers KV shows a write straight away only where it was made; other places can serve the old
  // page for another minute. A marker in place of the record is seen at least as soon as a delete.
  await kv.put(`portfolio:${id}`, JSON.stringify({ gone: true }), GONE);
  await kv.delete(`poster:${id}`);
  return [200, { removed: true }];
}

/** Takes away a portfolio's preview picture, for good, because people complained. */
export async function flag(kv, id) {
  const record = await load(kv, id);
  if (!record) return;
  await kv.put(`portfolio:${id}`, JSON.stringify({ ...record, hasPoster: false, flagged: true }), KEEP);
  await kv.delete(`poster:${id}`);
}

export async function poster(kv, id) {
  return (await load(kv, id))?.hasPoster ? kv.getBytes(`poster:${id}`) : null;
}
