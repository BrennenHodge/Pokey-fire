// The cards the app knows and what they're worth: the static catalogue (public/data/), the nightly
// prices (services.blobs), and TCGdex for the details of a single card.
import { briefAt, briefOf, buildIndex, distance, fold, imageOf, isJapanese, normNumber, rank } from '../../shared/search.js';
import { boundedCache, sharedLookups } from './prices/cache.js';
import { rowFromTcgdex, shardKey, shardOf } from './prices/cardmarket.js';
import { eurUsd, forgetRate } from './prices/fx.js';
import { pointsOf } from './prices/history.js';
import { historyKey, pricesKey } from './prices/keys.js';
import { buildVariants, printingsOf, unpackPrinting } from './prices/printings.js';
import { cardDetail, forgetCards } from './tcgdex.js';

// ---- Static files, kept for as long as the server runs ----

const files = new Map();
const loadOnce = sharedLookups();

async function loadFile(services, name, prepare) {
  if (files.has(name)) return files.get(name);
  return loadOnce(services, name, async () => {
    const res = await services.asset(`/data/${name}.json`);
    if (!res.ok) throw new Error(`public/data/${name}.json is missing`);
    const text = await res.text();
    // Another request may have got there first, and two copies may not fit in memory.
    if (!files.has(name)) files.set(name, prepare(JSON.parse(text)));
    return files.get(name);
  });
}

/** Search index (see shared/search.js) of every card in a language: 'en' or 'ja'. */
export const loadIndex = (services, lang) => loadFile(services, `catalogue-${lang}`, buildIndex);

const loadPrintings = (services) => loadFile(services, 'printings-en', (file) => file.cards);

/** Every Cardmarket product our cards point at, for the nightly sync. */
export async function cardmarketIds(services) {
  const ids = new Set();
  for (const list of Object.values(await loadPrintings(services))) for (const row of list) if (row[2]) ids.add(row[2]);
  return ids;
}

// ---- Prices ----

// Prices change once a day, so a few minutes' memory saves most of the reads.
const blobCache = boundedCache({ max: 160, ttl: 10 * 60 * 1000 });
const readBlob = (services, key) => blobCache.get(services, key, async () => JSON.parse((await services.blobs.get(key)) || 'null'));

/** Forgets everything in memory (for tests and for the sync script). */
export function forgetAll() {
  files.clear();
  blobCache.clear();
  forgetCards();
  forgetRate();
}

// TCGdex's copy of the prices, for groups the nightly sync hasn't covered (yet). Where it has, its word is
// final: the card page and the price refresh must agree.
function pricesInDetail(detail) {
  const tcgplayer = new Map();
  const cardmarket = new Map();
  for (const pricing of [detail?.pricing, ...(detail?.variants_detailed || []).map((v) => v.pricing)]) {
    for (const [finishKey, p] of Object.entries(pricing?.tcgplayer || {})) {
      if (!p?.productId) continue;
      const entry = tcgplayer.get(p.productId) || { asOf: pricing.tcgplayer.updated || null, prices: {} };
      entry.prices[finishKey] = [p.marketPrice ?? null, p.lowPrice ?? null, p.midPrice ?? null, p.highPrice ?? null];
      tcgplayer.set(p.productId, entry);
    }
    const cm = pricing?.cardmarket;
    if (cm?.idProduct) cardmarket.set(cm.idProduct, { asOf: cm.updated || null, row: rowFromTcgdex(cm) });
  }
  return { tcgplayer, cardmarket };
}

const usesTcgcsv = (services) => services.vars.TCGCSV_OFF !== '1';

// Loads the stored prices of some printings and answers buildVariants' questions about them.
async function priceSource(services, printings, detail = null) {
  const groupOf = new Map(printings.filter((p) => p.product && p.group).map((p) => [p.product, p.group]));
  const groups = usesTcgcsv(services) ? [...new Set(groupOf.values())] : [];
  const shards = [...new Set(printings.filter((p) => p.cardmarket).map((p) => shardOf(p.cardmarket)))];
  const [rate, groupBlobs, shardBlobs] = await Promise.all([
    eurUsd(services),
    Promise.all(groups.map(async (g) => [g, await readBlob(services, pricesKey(g))])).then((rows) => new Map(rows)),
    Promise.all(shards.map(async (s) => [s, await readBlob(services, shardKey(s))])).then((rows) => new Map(rows)),
  ]);
  const live = pricesInDetail(detail);
  return {
    eurUsd: rate,
    tcgplayer(product) {
      const blob = groupBlobs.get(groupOf.get(product));
      if (!blob) return live.tcgplayer.get(product) || null;
      return blob.rows[product] ? { asOf: blob.asOf, prices: blob.rows[product] } : null;
    },
    cardmarket(id) {
      const blob = shardBlobs.get(shardOf(id));
      const row = blob?.rows[id];
      return row ? { asOf: blob.asOf, row } : live.cardmarket.get(id) || null;
    },
    covers: (p) => (p.group ? groupBlobs.get(p.group) : !p.cardmarket || shardBlobs.get(shardOf(p.cardmarket))) != null,
  };
}

const JP_ID = /^jp-(\d+)$/;

// The printings of a card from the static files, or null for a card they don't have.
async function knownPrintings(services, id) {
  const jp = id.match(JP_ID);
  if (!jp) {
    const all = await loadPrintings(services);
    return Object.hasOwn(all, id) ? all[id].map(unpackPrinting) : null;
  }
  const brief = briefOf(await loadIndex(services, 'ja'), id);
  if (!brief) return null;
  const group = Number(brief.setId.replace('jp-g', ''));
  return [{ product: Number(jp[1]), group, cardmarket: null, name: '', types: [], firstEdition: false, shadowless: false, stamped: false, main: true }];
}

function printingsInDetail(detail) {
  const { tcgplayer, cardmarket } = detail.pricing || {};
  const product = Object.values(tcgplayer || {}).find((p) => p?.productId)?.productId;
  return printingsOf(detail.variants_detailed, { card: detail.thirdParty || { tcgplayer: product, cardmarket: cardmarket?.idProduct } });
}

// ---- Cards ----

const DETAIL_WAIT_MS = 3000;

function within(ms, promise) {
  let timer;
  const tooLong = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer in ${ms} ms`)), ms);
  });
  return Promise.race([promise, tooLong]).finally(() => clearTimeout(timer));
}

/**
 * One card with its prices, or null if there is no such card. Works without TCGdex for catalogued cards.
 * `quick` doesn't ask TCGdex at all when we have the prices: no illustrator, HP or types. `visitor`: who's asking.
 */
export async function getCard(services, id, { quick = false, visitor = null } = {}) {
  const jp = JP_ID.test(id);
  const index = await loadIndex(services, jp ? 'ja' : 'en');
  const at = index.ids.get(id);
  const brief = at === undefined ? null : briefAt(index, at);
  if (jp && !brief) return null;
  const known = await knownPrintings(services, id);
  const stored = known && (await priceSource(services, known));
  let detail = null;
  if (!jp && !(quick && brief && known?.every(stored.covers))) {
    try {
      // For a catalogued card the details are a bonus, not worth a long wait.
      const asked = cardDetail(services, id, visitor);
      // If it comes too late for this answer, the next one can use it.
      services.waitUntil(asked.catch(() => {}));
      detail = await (brief ? within(DETAIL_WAIT_MS, asked) : asked);
    } catch (err) {
      if (!brief) throw err;
      console.error('card details unavailable', err.message);
    }
  }
  if (!brief && !detail) return null;

  const printings = known || (detail ? printingsInDetail(detail) : []);
  const source = detail || !stored ? await priceSource(services, printings, detail) : stored;
  const set = brief && index.sets[index.cards[at][0]];
  const picture = brief ? imageOf(index, at) : detail.image && { small: `${detail.image}/low.webp`, large: `${detail.image}/high.webp` };
  return {
    id,
    lang: jp ? 'ja' : 'en',
    name: brief?.name ?? detail.name,
    number: brief?.number ?? detail.localId,
    rarity: brief?.rarity ?? detail?.rarity ?? null,
    illustrator: detail?.illustrator ?? null,
    hp: detail?.hp ?? null,
    types: detail?.types ?? [],
    image: picture?.large ?? null,
    imageSmall: picture?.small ?? null,
    set: set
      ? { id: set.id, name: set.name, code: set.code, total: set.total, logo: set.logo, symbol: set.symbol }
      : { id: detail.set.id, name: detail.set.name, code: null, total: detail.set.cardCount?.official ?? null, logo: null, symbol: null },
    prices: { currency: 'USD', eurUsd: source.eurUsd, variants: buildVariants(printings, source) },
  };
}

/** Several cards with prices, in the order asked for; unknown ones are left out. Options as for getCard. */
export async function getCards(services, ids, options) {
  return (await Promise.all(ids.map((id) => getCard(services, id, options)))).filter(Boolean);
}

// Cards the nightly prices don't cover cost a TCGdex call each, so one request only gets so many: fewer
// still of cards that may not exist.
const MAX_LIVE = 30;
const MAX_UNKNOWN = 5;
const LIVE_AT_ONCE = 6;

/** Prices for up to 100 cards at once: { prices: { [id]: { variants } }, missing: [id] }. Options as for getCard. */
export async function pricesFor(services, ids, options) {
  const prices = {};
  const missing = [];
  const known = new Map();
  await Promise.all(ids.map(async (id) => known.set(id, await knownPrintings(services, id))));
  const source = await priceSource(services, [...known.values()].flatMap((list) => list || []));
  const live = [];
  let unknown = 0;
  for (const id of ids) {
    const printings = known.get(id);
    if (printings?.every(source.covers) || (printings && (JP_ID.test(id) || !usesTcgcsv(services)))) prices[id] = { variants: buildVariants(printings, source) };
    else if (!JP_ID.test(id) && live.length < MAX_LIVE && (printings || ++unknown <= MAX_UNKNOWN)) live.push(id);
    else missing.push(id);
  }
  const queue = [...live];
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      const card = await getCard(services, id, options).catch(() => null);
      if (card) prices[id] = { variants: card.prices.variants };
      else missing.push(id);
    }
  };
  await Promise.all(Array.from({ length: LIVE_AT_ONCE }, worker));
  return { prices, missing };
}

/** Daily TCGplayer prices of one variant: [['2026-12-06', 1.23], ...], oldest first. */
export async function historyFor(services, id, variantKey) {
  const key = variantKey.match(/^tp-(\d+)-([a-z0-9-]+)$/);
  if (!key || !usesTcgcsv(services)) return [];
  const printing = (await knownPrintings(services, id))?.find((p) => p.product === Number(key[1]));
  if (!printing?.group) return [];
  return pointsOf(JSON.parse((await services.blobs.get(historyKey(printing.group))) || 'null'), `${key[1]}-${key[2]}`);
}

// ---- Matching what was read off a card ----

function nameScore(index, i, name) {
  if (!name) return 0;
  const own = isJapanese(name) ? index.local?.[i] || '' : fold(index.cards[i][2]);
  if (own === name) return 4;
  if (!own) return 0;
  const [a, b] = [name.split(' '), own.split(' ')];
  const shared = a.filter((w) => b.includes(w)).length;
  if (shared) return (3 * shared) / Math.max(a.length, b.length);
  return distance(name, own, 3) <= Math.min(3, Math.floor(own.length / 4)) ? 2.5 : 0;
}

/**
 * Catalogue cards that fit what was read off a photo, best first. Each is a Brief plus
 *   score      higher is better; 11 or more means name, number and set all agree
 *   agreed     which of 'name', 'number', 'setTotal', 'setCode', 'setName' match exactly
 *   codeAgrees whether the set code matches; null if none was read or it isn't one we know
 */
export async function candidatesFor(services, { name, number, setTotal, setCode, setName, lang = 'en' }, { limit = 60 } = {}) {
  const index = await loadIndex(services, lang === 'ja' ? 'ja' : 'en');
  const wantName = fold(name);
  const wantNumber = normNumber(number);
  const wantTotal = Number(String(setTotal ?? '').replace(/\D/g, '')) || null;
  const codeSets = index.codes.get(fold(setCode).replace(/ /g, '')) || null;
  const wantSet = fold(setName);

  const found = new Set(wantNumber ? index.numbers.get(wantNumber) : []);
  if (wantName) for (const { i } of rank(index, { words: wantName.split(' '), number: null, total: null }).slice(0, 400)) found.add(i);
  if (codeSets && !wantName && !wantNumber) return [];

  const rows = [];
  for (const i of found) {
    const [s, cardNumber] = index.cards[i];
    const set = index.sets[s];
    const byName = nameScore(index, i, wantName);
    const agreed = [];
    if (byName === 4) agreed.push('name');
    if (wantNumber && normNumber(cardNumber) === wantNumber) agreed.push('number');
    if (wantTotal && set.total === wantTotal) agreed.push('setTotal');
    const codeAgrees = codeSets ? codeSets.includes(s) : null;
    if (codeAgrees) agreed.push('setCode');
    if (wantSet && fold(set.name) === wantSet) agreed.push('setName');
    const has = (field) => agreed.includes(field);
    const score = byName + (has('number') ? 4 : 0) + (has('setTotal') || has('setCode') ? 3 : 0) + (has('setTotal') && has('setCode') ? 0.5 : 0) + (has('setName') ? 1 : 0);
    if (score > 0) rows.push({ i, score, agreed, codeAgrees });
  }
  rows.sort((a, b) => b.score - a.score || index.boost[b.i] - index.boost[a.i]);
  return rows.slice(0, limit).map(({ i, ...match }) => ({ ...briefAt(index, i), ...match }));
}
