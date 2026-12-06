// Shared portfolios: a snapshot of someone's cards and values behind an unguessable link.
// Used by the local Express server (file store) and the Cloudflare Worker (KV store).
// A store is { get(key), put(key, string), delete(key), getBytes(key), putBytes(key, Uint8Array) }.

const IMAGE_HOST = 'https://assets.tcgdex.net/';
const MAX_ITEMS = 2000;
const MAX_POSTER_BYTES = 600 * 1024;
const ID_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
export const ID_PATTERN = '[a-z0-9]{10}';
const ID_RE = new RegExp(`^${ID_PATTERN}$`);

function randomString(length, alphabet) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
}

async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Everything in a snapshot ends up on a public page, so keep it to plain short text.
const text = (value, max) =>
  String(value ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .trim()
    .slice(0, max);

function cleanItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = text(raw.name, 80);
  if (!name) return null;
  const price = Number(raw.price);
  const quantity = Math.floor(Number(raw.quantity));
  const image = typeof raw.image === 'string' && raw.image.startsWith(IMAGE_HOST) && /^[\w./:-]+\.(webp|png|jpg)$/.test(raw.image) ? raw.image : null;
  const cardId = typeof raw.cardId === 'string' && /^[\w.!?-]{1,40}$/.test(raw.cardId) ? raw.cardId : null;
  return {
    cardId,
    name,
    setName: text(raw.setName, 80),
    number: text(raw.number, 12),
    rarity: text(raw.rarity, 40) || null,
    image,
    variantLabel: text(raw.variantLabel, 60),
    approx: raw.approx === true,
    quantity: quantity >= 1 && quantity <= 999 ? quantity : 1,
    price: price > 0 && price < 1e7 ? Math.round(price * 100) / 100 : 0,
  };
}

function cleanSnapshot(body) {
  const name = text(body?.name, 30);
  if (name.length < 3) throw new Error('A portfolio needs a username.');
  if (!Array.isArray(body?.items) || !body.items.length) throw new Error('Add at least one card before sharing.');
  if (body.items.length > MAX_ITEMS) throw new Error(`A shared portfolio can hold up to ${MAX_ITEMS} different cards.`);
  const items = body.items.map(cleanItem).filter(Boolean);
  if (!items.length) throw new Error('Add at least one card before sharing.');
  return { name, items };
}

// The link preview picture, sent as a JPEG data URL. Optional.
function decodePoster(poster) {
  const m = typeof poster === 'string' ? poster.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/) : null;
  if (!m) return null;
  const bytes = Uint8Array.from(atob(m[1]), (ch) => ch.charCodeAt(0));
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  return isJpeg && bytes.length <= MAX_POSTER_BYTES ? bytes : null;
}

const summary = (items) => ({
  total: Math.round(items.reduce((sum, i) => sum + i.price * i.quantity, 0) * 100) / 100,
  cards: items.reduce((sum, i) => sum + i.quantity, 0),
});

async function load(store, id) {
  if (!ID_RE.test(String(id))) return null;
  const raw = await store.get(`portfolio:${id}`);
  return raw ? JSON.parse(raw) : null;
}

/** Body: { name, items, poster?, id?, key? }. With a matching id + key it updates that link. */
export async function save(store, body) {
  let snapshot;
  try {
    snapshot = cleanSnapshot(body);
  } catch (err) {
    return [400, { error: err.message }];
  }
  const now = new Date().toISOString();
  let id = null;
  let key = null;
  let createdAt = now;
  if (body.id && body.key) {
    const existing = await load(store, body.id);
    if (existing && existing.keyHash === (await sha256(String(body.key)))) {
      id = existing.id;
      key = String(body.key);
      createdAt = existing.createdAt;
    }
  }
  if (!id) {
    id = randomString(10, ID_ALPHABET);
    key = randomString(32, ID_ALPHABET);
  }
  const poster = decodePoster(body.poster);
  const record = { v: 1, id, ...snapshot, ...summary(snapshot.items), hasPoster: Boolean(poster), createdAt, updatedAt: now, keyHash: await sha256(key) };
  await store.put(`portfolio:${id}`, JSON.stringify(record));
  if (poster) await store.putBytes(`poster:${id}`, poster);
  else await store.delete(`poster:${id}`);
  return [200, { id, key, updatedAt: now }];
}

/** The public view of a portfolio (never includes the owner's key). */
export async function read(store, id) {
  const record = await load(store, id);
  if (!record) return null;
  const { keyHash, v, ...portfolio } = record;
  return portfolio;
}

export async function get(store, id) {
  const portfolio = await read(store, id);
  return portfolio ? [200, { portfolio }] : [404, { error: 'This portfolio link is no longer shared.' }];
}

export async function remove(store, id, key) {
  const record = await load(store, id);
  if (!record) return [200, { removed: true }];
  if (record.keyHash !== (await sha256(String(key || '')))) return [403, { error: 'Only the owner can stop sharing this portfolio.' }];
  await store.delete(`portfolio:${id}`);
  await store.delete(`poster:${id}`);
  return [200, { removed: true }];
}

export async function poster(store, id) {
  if (!ID_RE.test(String(id))) return null;
  return store.getBytes(`poster:${id}`);
}
