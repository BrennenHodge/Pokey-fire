// Builds the static card data in public/data/ from the feeds saved by crawl-tcgdex.mjs:
//   catalogue-en.json, catalogue-ja.json   every card, for search (format: shared/search.js)
//   printings-en.json                      which TCGplayer and Cardmarket products each English card is
//                                          (read by the server only, through services.asset)
//
//   node scripts/crawl-tcgdex.mjs && node scripts/build-catalogue.mjs
// Run both when a new set comes out. Both take the cache folder as an optional argument.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { packPrinting, printingsOf } from '../server/src/prices/printings.js';
import { distance, fold, normNumber } from '../shared/search.js';
import { checkCardmarket } from './cardmarket.mjs';
import { englishTraits, japaneseTraits } from './traits.mjs';

const cacheDir = process.argv.slice(2).find((a) => !a.startsWith('--')) || join(tmpdir(), 'card-catalogue');
const outDir = fileURLToPath(new URL('../public/data/', import.meta.url));
const load = async (name) => JSON.parse(await readFile(join(cacheDir, name), 'utf8'));

// TCGdex links these Brilliant Stars Trainer Gallery cards to the main-set card of the same name,
// and two Celebrations reprints to the new cards of the same name.
const PRODUCT_OVERRIDES = {
  'swsh9tg-TG06': 264214,
  'swsh9tg-TG07': 264215,
  'swsh9tg-TG08': 264216,
  'swsh9tg-TG16': 264221,
  'swsh9tg-TG17': 264222,
  'swsh9tg-TG24': 264228,
  'swsh9tg-TG26': 264229,
  'cel25cc-CC020': 250337,
  'cel25cc-CC021': 250338,
};
// Reprints that carry the number of the original card.
const REPRINT_SETS = new Set(['30th-c', 'cel25cc']);
// TCGplayer groups that can't be worked out from TCGdex's own links.
const EXTRA_GROUPS = { base1: [1663], sma: [2594], xyp: [1451], bwp: [1407], dpp: [1421], hgssp: [1453], np: [1423], basep: [1418], bw11: [1465], g1: [1729], smp: [1861] };
const JUMBO_GROUP = 1528;
const THEME_DECK_GROUP = 1840;

const [setsEn, setsJa, products, groups3, groups85, cardmarket] = await Promise.all(['sets-en.json', 'sets-ja.json', 'products.json', 'groups-3.json', 'groups-85.json', 'cardmarket.json'].map(load));
const details = new Map((await readFile(join(cacheDir, 'details.ndjson'), 'utf8')).split('\n').filter(Boolean).map((line) => JSON.parse(line)).map((d) => [d.id, d]));
// They were saved as they arrived: in a fixed order, the same data always builds the same files.
for (const list of [setsEn, setsJa]) list.sort((a, b) => (a.id < b.id ? -1 : 1));
for (const list of [groups3, groups85]) list.sort((a, b) => a.groupId - b.groupId);
products.sort((a, b) => a.id - b.id);
const productById = new Map(products.map((p) => [p.id, p]));
const byGroup = Map.groupBy(products, (p) => p.group);

// Giant cards and bundles.
const isNotACard = (p) => p.group === JUMBO_GROUP || /[([][^)\]]*\b(jumbo|oversized?|set of \d+)\b/i.test(p.name);
const compareNumber = (n) => normNumber(n) || n; // Unown's "!" and "?"
const numberOf = (p) => compareNumber(String(p.number ?? '').split('/')[0]);
// "Charizard ex - 199/165 (Full Art)" -> "Charizard ex"
const BRACKETS = /\([^()]*\)|\[[^[\]]*\]/g; // "(Prerelease [Staff])" is one
const plainName = (p) => p.name.replace(BRACKETS, '').replace(/\s+-\s+[\w/-]*\d[\w/-]*\s*$/, '').replace(/\s+-\s*$/, '').trim();

function namesAgree(a, b) {
  const [x, y] = [fold(a), fold(b)];
  const [xs, ys] = [x.replace(/ /g, ''), y.replace(/ /g, '')];
  if (xs.includes(ys) || ys.includes(xs)) return true;
  if (distance(xs, ys, 2) <= 2) return true; // "Drowsee"
  const words = x.split(' ').filter((w) => w.length > 2 && w !== 'energy');
  return words.some((w) => y.split(' ').includes(w));
}

// What TCGplayer's name for a product says about the printing, leaving out what describes the card itself.
const CARD_WORDS = /^(#?\d.*|[a-z]{1,3}\d+|full art|\d+ full art|secret|alternate (full )?art( secret)?|alternate full art|delta species|team plasma|prime|shiny|gym|legend|.*\bunown\b.*|prism star|ace spec|radiant collection|classic collection|secret rare|special|basic|supporter|top|bottom|left|right|top (left|right)|bottom (left|right)|.* forme?|.*full art.*|rainbow.*|gold)$/i;
function printingName(p, cardName) {
  return (p.name.match(BRACKETS) || [])
    .map((s) => s.replace(/[()[\]]/g, ' ').replace(/ +/g, ' ').trim())
    .filter((s) => !CARD_WORDS.test(s) && !fold(cardName).includes(fold(s)))
    .map((s) => s.replace(/ (pattern|stamped|stamp)$/i, '').replace(/^poke ball$/i, 'Poké Ball').replace(/^pokemon/i, 'Pokémon'))
    .join(' ');
}
const isFoilName = (name) => /holo|ball|energy symbol|^team rocket$/i.test(name);

// The product ids TCGdex has for a card as a whole.
const idsOf = (detail) => ({ tcgplayer: Object.values(detail?.legacy.tcgplayer || {}).find(Boolean) ?? null, cardmarket: detail?.legacy.cardmarket ?? null });

// ---- English: which TCGplayer groups hold each set's cards ----
const setName = (name) => fold(name.replace(/^([A-Z]{2,4}\d*\w*( -|:)|EX)\s+/, '').replace(/&/g, 'and')).replace(/ (base set|promo cards|promos)$/, '');
const groupsByName = Map.groupBy(groups3, (g) => setName(g.name));
const homeGroups = new Map();
for (const set of setsEn) {
  const votes = new Map();
  for (const c of set.cards) {
    const detail = details.get(c.id);
    const ids = [idsOf(detail).tcgplayer, ...(detail?.variants || []).map((v) => v.thirdParty?.tcgplayer)];
    const seen = new Set(ids.map((id) => productById.get(id)?.group).filter(Boolean));
    for (const g of seen) votes.set(g, (votes.get(g) || 0) + 1);
  }
  const home = [...votes].filter(([g, n]) => n >= set.cards.length * 0.4 && g !== JUMBO_GROUP).map(([g]) => g);
  if (!home.length && !EXTRA_GROUPS[set.id]) {
    home.push(...(groupsByName.get(setName(set.name)) || []).map((g) => g.groupId));
    console.log(`No links for ${set.id} ${set.name}: using group ${home.join(', ') || 'none'}`);
  }
  homeGroups.set(set.id, [...new Set([...home, ...(EXTRA_GROUPS[set.id] || [])])]);
}

const stats = { noDetail: 0, wrongNumber: new Set(), wrongName: new Set(), shared: new Set(), filled: 0, added: 0, unmapped: 0 };
const printings = new Map(); // card id -> printings
for (const set of setsEn) {
  const home = homeGroups.get(set.id).flatMap((g) => byGroup.get(g) || []).filter((p) => p.rarity !== 'Code Card' && p.number && !isNotACard(p));
  const homeByNumber = Map.groupBy(home, numberOf);
  for (const card of set.cards) {
    const detail = details.get(card.id);
    if (!detail) stats.noDetail += 1;
    const number = compareNumber(decodeURIComponent(card.localId));
    const reject = (why, p) => {
      stats[why].add(`${card.id} ${card.name} / ${p.name} ${p.number ?? ''}`);
      return null;
    };
    const productFor = (id) => {
      if (PRODUCT_OVERRIDES[card.id]) return PRODUCT_OVERRIDES[card.id];
      const p = productById.get(id);
      if (!p || isNotACard(p)) return null;
      if (!namesAgree(plainName(p), card.name)) return reject('wrongName', p);
      if (p.number && !REPRINT_SETS.has(set.id) && numberOf(p) !== number) return reject('wrongNumber', p);
      return id;
    };
    const list = printingsOf(detail?.variants, { card: idsOf(detail), productFor });
    const hadProducts = list.some((p) => p.product);
    for (const p of homeByNumber.get(number) || []) {
      if (list.some((x) => x.product === p.id) || !namesAgree(plainName(p), card.name)) continue;
      list.push({ product: p.id, group: p.group, cardmarket: null, name: printingName(p, card.name), types: [], firstEdition: false, shadowless: p.group === 1663, stamped: false, main: false, added: true });
    }
    printings.set(card.id, { card, set, list, hadProducts });
  }
}

// A product belongs to one card. Where several claim it, TCGdex's link beats ours, and the product's own
// set beats others; if that doesn't settle it, nobody gets it.
const claims = new Map();
for (const entry of printings.values()) for (const p of entry.list) if (p.product) claims.set(p.product, [...(claims.get(p.product) || []), entry]);
for (const [product, entries] of claims) {
  if (entries.length < 2) continue;
  const linked = entries.filter((e) => e.list.some((p) => p.product === product && !p.added));
  const atHome = entries.filter((e) => homeGroups.get(e.set.id).includes(productById.get(product).group));
  const keeper = [linked, atHome].find((list) => list.length === 1)?.[0] ?? null;
  stats.shared.add(`${product} ${productById.get(product).name}: ${entries.map((e) => e.card.id).join(', ')} -> ${keeper?.card.id || 'nobody'}`);
  for (const e of entries) if (e !== keeper) e.list = e.list.filter((p) => p.product !== product);
}

for (const entry of printings.values()) {
  const { card, list } = entry;
  const used = new Set();
  for (const p of list) {
    if (p.product) {
      const product = productById.get(p.product);
      p.group = product.group;
      // Where TCGdex doesn't say what's special about a printing, TCGplayer's name often does.
      const theirs = printingName(product, card.name);
      if (theirs && (!p.name || used.has(p.name))) {
        p.name = theirs;
        p.stamped = !isFoilName(theirs);
      }
      if (p.group === 1663 && !p.shadowless) Object.assign(p, { shadowless: true, name: p.name || 'Shadowless' });
      if (p.shadowless && !p.name) p.name = 'Shadowless';
      if (!isFoilName(p.name) && p.name && !p.shadowless) p.stamped = true;
      // Theme decks have their own non-holo copies of holo cards.
      if (p.group === THEME_DECK_GROUP && list.some((x) => x.product && productById.get(x.product).group !== THEME_DECK_GROUP)) {
        p.stamped = true;
        if (!/(?<!non-)holo/i.test(p.name)) p.name = 'Theme Deck';
      }
    }
    used.add(p.name);
  }
  // A Cardmarket listing with nothing special about it is the ordinary card under another number.
  const ordinary = list.find((p) => p.product && !p.name) || list.find((p) => p.product && p.main) || list.find((p) => p.product);
  for (const p of ordinary ? [...list] : []) {
    if (p.product || p.name || p.firstEdition) continue;
    ordinary.cardmarket ??= p.cardmarket;
    list.splice(list.indexOf(p), 1);
  }
  // The only printing of a card needs no name to tell it from others.
  if (list.length === 1 && list[0].product && !list[0].shadowless && !isFoilName(list[0].name)) Object.assign(list[0], { name: '', stamped: false });
  // Two unnamed products for one card: the first is the card, the rest are unclear, unless they were
  // TCGdex's own links.
  const plain = list.filter((p) => p.product && !p.name);
  entry.list = list.filter((p) => !(p.added && plain.includes(p) && p !== plain[0]));
  if (!entry.list.length) entry.list.push({ product: null, group: null, cardmarket: null, name: '', types: [], firstEdition: false, shadowless: false, stamped: false, main: true });
  if (!entry.list.some((p) => p.main)) (entry.list.find((p) => p.product && !p.name) || entry.list.find((p) => p.product) || entry.list[0]).main = true;
  entry.list.sort((a, b) => b.main - a.main);
}

const hadEuro = new Set([...printings].filter(([, { list }]) => list.some((p) => p.cardmarket)).map(([id]) => id));
const cardsBySet = Map.groupBy(printings.values(), (entry) => entry.set);
const euro = checkCardmarket(
  [...cardsBySet.values()].map((entries) => entries.map(({ card, list }) => ({ id: card.id, name: card.name, number: decodeURIComponent(card.localId), list }))),
  cardmarket.products
);
for (const entry of printings.values()) {
  entry.list = entry.list.filter((p) => p.product || p.cardmarket);
  if (entry.list.length && !entry.list.some((p) => p.main)) entry.list[0].main = true;
  stats.added += entry.list.filter((p) => p.added && entry.hadProducts).length;
  if (!entry.hadProducts && entry.list.some((p) => p.product)) stats.filled += 1;
  if (!entry.list.some((p) => p.product)) stats.unmapped += 1;
}

// ---- English catalogue ----
const byDate = (a, b) => String(a.releaseDate || '').localeCompare(String(b.releaseDate || ''));
const abbreviation = new Map(groups3.map((g) => [g.groupId, g.abbreviation]));
const rarityTable = () => {
  const names = [];
  return { names, of: (name) => (!name || name === 'None' ? -1 : names.includes(name) ? names.indexOf(name) : names.push(name) - 1) };
};

// How many of a set's cards come in each finish. (TCGdex's own counts include every stamp and error.)
function finishesOf(detail) {
  const keys = Object.keys(detail?.legacy.tcgplayer || {});
  if (keys.length) return new Set(keys.map((k) => (k.includes('reverse') ? 'reverse' : k.includes('holofoil') ? 'holo' : 'normal')));
  return new Set((detail?.variants || []).filter((v) => !v.size || v.size === 'standard').map((v) => v.type));
}
function finishCounts(set) {
  const all = set.cards.map((c) => details.get(c.id));
  const having = (finish) => all.filter((d) => finishesOf(d).has(finish)).length;
  return { normal: having('normal'), holo: having('holo'), reverse: having('reverse'), firstEd: all.filter((d) => d?.variants.some((v) => v.stamp?.includes('1st-edition'))).length };
}

const en = rarityTable();
const sortedEn = [...setsEn].sort(byDate).filter((s) => s.cards.length);
const catalogueEn = {
  lang: 'en',
  rarities: en.names,
  sets: sortedEn.map((s) => ({
    id: s.id,
    name: s.name,
    code: s.abbreviation?.official || null,
    codes: [...new Set([s.tcgOnline, ...homeGroups.get(s.id).map((g) => abbreviation.get(g))])].filter((c) => c && c !== 'PR' && c !== s.abbreviation?.official),
    series: s.serie.name,
    serie: s.serie.id,
    total: s.cardCount.official || null,
    totalAll: s.cardCount.total,
    released: s.releaseDate || null,
    logo: s.logo ? `${s.logo}.webp` : null,
    symbol: s.symbol ? `${s.symbol}.webp` : null,
    counts: finishCounts(s),
  })),
  cards: sortedEn.flatMap((s, i) =>
    s.cards.map((c) => {
      const row = [i, c.localId, c.name, en.of(details.get(c.id)?.rarity), c.image ? 1 : 0];
      const product = c.image ? null : printings.get(c.id).list.find((p) => p.product && productById.get(p.product).image)?.product;
      return product ? [...row.slice(0, 4), 2, product] : row;
    })
  ),
};

const traitRows = sortedEn.flatMap((s) => s.cards.map((c) => ({ name: c.name, released: s.releaseDate, traits: details.get(c.id)?.traits, finishes: finishesOf(details.get(c.id)), printings: printings.get(c.id).list })));
catalogueEn.traits = englishTraits(traitRows);

// ---- Japanese catalogue: TCGplayer's Japanese products, with names and pictures from TCGdex ----
const jaSetByCode = new Map(setsJa.map((s) => [fold(s.id), s]));
const isSingle = (p) => (p.number || p.rarity) && !isNotACard(p) && p.rarity !== 'Code Card';
const groupCode = (g) => g.abbreviation || g.name.match(/^([A-Za-z0-9+-]{1,6}):/)?.[1] || null;
const codeCounts = Map.groupBy(groups85, (g) => fold(groupCode(g) || ''));
const ja = rarityTable();
const jaSets = [];
const jaCards = [];
const joined = { matched: 0, total: 0 };
const tcgdexSet = (g) => {
  const code = groupCode(g);
  // A code used by two groups (BW3: Hail Blizzard, BW3: Psycho Drive) can't say which set is which.
  return code && codeCounts.get(fold(code)).length === 1 ? jaSetByCode.get(fold(code)) : null;
};
const tcgdexCardsOf = (g) => new Map((tcgdexSet(g)?.cards || []).map((c) => [normNumber(c.localId), c]));

// How often each English name goes with each Japanese one, and the other way round. Some sets use a number
// twice, for different cards: there, the wrong pair loses to other sets' pairs both ways.
const localNames = new Map(); // English name -> Map(Japanese name -> count)
const englishNames = new Map();
const count = (map, a, b) => map.set(a, (map.get(a) || new Map()).set(b, (map.get(a)?.get(b) || 0) + 1));
for (const g of groups85) {
  const cards = tcgdexCardsOf(g);
  for (const p of (byGroup.get(g.groupId) || []).filter((x) => isSingle(x) && x.number && cards.has(numberOf(x)))) {
    const { name } = cards.get(numberOf(p));
    count(localNames, plainName(p), name);
    count(englishNames, name, plainName(p));
  }
}
// The most times a name goes with anything but `other`.
const rival = (counts, other) => Math.max(0, ...[...counts].filter(([name]) => name !== other).map(([, n]) => n));
function cardFor(p, card) {
  if (!card) return null;
  const ours = localNames.get(plainName(p));
  const n = ours.get(card.name);
  return rival(ours, card.name) > n && rival(englishNames.get(card.name), plainName(p)) >= n ? null : card;
}
for (const g of [...groups85].sort((a, b) => a.publishedOn.localeCompare(b.publishedOn))) {
  const singles = (byGroup.get(g.groupId) || []).filter(isSingle);
  if (!singles.length) continue;
  const tcgdex = tcgdexSet(g);
  const tcgdexCards = tcgdexCardsOf(g);
  const totals = Map.groupBy(singles.map((p) => Number(p.number?.split('/')[1])).filter(Boolean), (n) => n);
  // Only when most cards say so: a few odd ones don't give a promo series a total.
  const total = [...totals].find(([, cards]) => cards.length > singles.length / 2)?.[0] ?? null;
  const index = jaSets.length;
  jaSets.push({
    id: `jp-g${g.groupId}`,
    name: g.name.replace(/^[A-Za-z0-9+-]{1,8}:\s+/, ''),
    nameLocal: tcgdex?.name,
    code: groupCode(g),
    series: 'Japanese',
    total,
    totalAll: singles.length,
    // Groups with no date of their own come back dated today.
    released: Date.now() - new Date(g.publishedOn) < 36 * 3600 * 1000 && new Date(g.publishedOn) <= Date.now() ? null : g.publishedOn.slice(0, 10),
    logo: null,
    symbol: null,
    images: tcgdex?.cards.some((c) => c.image) ? `${tcgdex.serie.id}/${tcgdex.id}` : undefined,
    counts: { normal: 0, holo: 0, reverse: 0, firstEd: 0 },
  });
  const rows = singles.map((p) => {
    const match = p.number && cardFor(p, tcgdexCards.get(numberOf(p)));
    const kind = p.name.match(/\(([^)]*(?:Pattern|Holo|Holofoil|Foil|Stamped|Staff)[^)]*)\)/)?.[0];
    const name = [plainName(p) || p.name, kind].filter(Boolean).join(' ');
    joined.total += 1;
    if (match) joined.matched += 1;
    const picture = match?.image ? 1 : p.image ? 2 : 0;
    return { plain: plainName(p), row: [index, match?.image ? match.localId : (p.number || '').split('/')[0].trim(), name, ja.of(p.rarity), picture, p.id, match?.name || ''] };
  });
  rows.sort((a, b) => String(a.row[1]).localeCompare(String(b.row[1]), 'en', { numeric: true }) || a.row[5] - b.row[5]);
  jaCards.push(...rows);
}
// A card TCGdex doesn't have usually shares its Japanese name with one it does.
let borrowed = 0;
for (const { plain, row } of jaCards) {
  if (row[6]) continue;
  const options = [...(localNames.get(plain) || [])].sort((a, b) => b[1] - a[1]);
  const all = options.reduce((n, [, count]) => n + count, 0);
  if (options.length && options[0][1] >= all * 0.8) {
    row[6] = options[0][0];
    borrowed += 1;
  }
}
const catalogueJa = { lang: 'ja', rarities: ja.names, sets: jaSets, cards: jaCards.map(({ row }) => (row[6] ? row : row.slice(0, 6))) };
catalogueJa.traits = japaneseTraits(jaCards.map(({ plain, row }) => ({ name: productById.get(row[5]).name, plain, hp: productById.get(row[5]).hp, released: jaSets[row[0]].released })), traitRows);

// ---- Write ----
await mkdir(outDir, { recursive: true });
const now = new Date().toISOString();
async function write(name, data) {
  const v = createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0, 10);
  const before = JSON.parse(await readFile(join(outDir, name), 'utf8').catch(() => 'null'));
  const built = before?.v === v ? before.built : now; // a file with nothing new in it stays the same
  const json = JSON.stringify({ v, built, ...data });
  await writeFile(join(outDir, name), json);
  console.log(`${name}: ${Math.round(json.length / 1024)} KB, ${Math.round(gzipSync(json).length / 1024)} KB gzipped`);
  return v;
}
// What /api/config reports, so the app can tell when its copy is out of date.
const versions = { en: await write('catalogue-en.json', catalogueEn), ja: await write('catalogue-ja.json', catalogueJa) };
await writeFile(join(outDir, 'versions.json'), JSON.stringify(versions));
const packed = {};
// A card with nothing known is left out: the server then asks TCGdex. One whose only link was wrong isn't.
for (const [id, { list }] of printings) if (list.length || hadEuro.has(id)) packed[id] = list.map(packPrinting);
await write('printings-en.json', { cards: packed });

console.log(`English: ${catalogueEn.cards.length} cards, ${catalogueEn.sets.length} sets, ${catalogueEn.rarities.length} rarities, ${catalogueEn.cards.filter((c) => !c[4]).length} without a picture`);
console.log(`Japanese: ${catalogueJa.cards.length} cards, ${catalogueJa.sets.length} sets; ${joined.matched} matched to TCGdex, ${borrowed} more given a Japanese name; pictures ${JSON.stringify([0, 1, 2].map((k) => catalogueJa.cards.filter((c) => c[4] === k).length))}`);
console.log(`Printings: ${stats.filled} cards filled from TCGplayer's list, ${stats.added} extra printings found, ${stats.unmapped} cards with no TCGplayer product, ${stats.noDetail} without details`);
console.log(`Rejected links: ${stats.wrongNumber.size} wrong number, ${stats.wrongName.size} wrong name, ${stats.shared.size} shared`);
console.log(`Cardmarket links: ${euro.wrongName.length} wrong name, ${euro.moved.length} put right by card order, ${euro.shared.length} shared`);
if (process.argv.includes('--verbose')) {
  for (const list of [stats.wrongNumber, stats.wrongName, stats.shared, ...Object.values(euro)]) for (const line of list) console.log(line);
}
