// Downloads everything build-catalogue.mjs needs from the public card feeds into a cache folder: TCGdex
// (card and set details), tcgcsv (TCGplayer's product list) and Cardmarket's product list. It can be
// stopped and run again: card details already in the cache are not fetched twice.
//
//   node scripts/crawl-tcgdex.mjs [cache folder] [--fresh]
import { appendFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const cacheDir = args.find((a) => !a.startsWith('--')) || join(tmpdir(), 'card-catalogue');
const fresh = args.includes('--fresh');
const TCGDEX = 'https://api.tcgdex.net/v2';
const TCGCSV = 'https://tcgcsv.com/tcgplayer';
const CARDMARKET = 'https://downloads.s3.cardmarket.com/productCatalog/productList/products_singles_6.json';
const headers = { 'user-agent': 'card-price-sync/1.0', accept: 'application/json' };
const file = (name) => join(cacheDir, name);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function getJson(url) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (attempt === 5) throw new Error(`${url}: ${err.message}`);
      await wait(attempt * 2000);
    }
  }
}

// Runs `job` over `items`, starting at most one every `gap` ms with `width` in flight.
async function pace(items, { gap, width }, job) {
  let next = 0;
  let slot = Date.now();
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++];
      slot = Math.max(slot + gap, Date.now());
      await wait(slot - Date.now());
      await job(item);
    }
  };
  await Promise.all(Array.from({ length: width }, worker));
}

const trimVariant = (v) => ({ type: v.type, subtype: v.subtype, size: v.size, stamp: v.stamp, foil: v.foil, thirdParty: v.thirdParty });

// What the search filters go by (see scripts/traits.mjs).
const traitsOf = (c) => ({ category: c.category, types: c.types, hp: c.hp, stage: c.stage, illustrator: c.illustrator, trainerType: c.trainerType, energyType: c.energyType });

// What an older version of the app showed for this card: the keys of TCGdex's top-level price block.
function legacyPricing(pricing) {
  const tcg = Object.entries(pricing?.tcgplayer || {}).filter(([, v]) => v && typeof v === 'object');
  return { tcgplayer: Object.fromEntries(tcg.map(([key, v]) => [key, v.productId])), cardmarket: pricing?.cardmarket?.idProduct ?? null };
}

await mkdir(cacheDir, { recursive: true });
if (fresh) await rm(file('details.ndjson'), { force: true });

// The lists change at most daily, and tcgcsv asks for no more than one full pass a day.
const isRecent = async (name) => Date.now() - ((await stat(file(name)).catch(() => null))?.mtimeMs ?? 0) < 20 * 3600 * 1000;

async function fetchLists() {
  const pocket = await getJson(`${TCGDEX}/en/series/tcgp`);
  const pocketSets = new Set(pocket.sets.map((s) => s.id));
  for (const lang of ['en', 'ja']) {
    const sets = (await getJson(`${TCGDEX}/${lang}/sets`)).filter((s) => !pocketSets.has(s.id));
    const details = [];
    await pace(sets, { gap: 70, width: 6 }, async (s) => {
      const d = await getJson(`${TCGDEX}/${lang}/sets/${encodeURIComponent(s.id)}`);
      if (d) details.push(d);
    });
    await writeFile(file(`sets-${lang}.json`), JSON.stringify(details));
    console.log(`${lang}: ${details.length} sets, ${details.reduce((n, d) => n + d.cards.length, 0)} cards`);
  }

  await writeFile(file('cardmarket.json'), JSON.stringify(await getJson(CARDMARKET)));

  const products = [];
  for (const category of [3, 85]) {
    const groups = (await getJson(`${TCGCSV}/${category}/groups`)).results;
    await pace(groups, { gap: 100, width: 3 }, async (g) => {
      const list = await getJson(`${TCGCSV}/${category}/${g.groupId}/products`);
      for (const p of list?.results || []) {
        const ext = Object.fromEntries((p.extendedData || []).map((e) => [e.name, e.value]));
        products.push({ id: p.productId, group: g.groupId, category, name: p.name, number: ext.Number ?? null, rarity: ext.Rarity ?? null, image: p.imageCount > 0, hp: Number(ext.HP) || null });
      }
    });
    await writeFile(file(`groups-${category}.json`), JSON.stringify(groups));
    console.log(`category ${category}: ${groups.length} groups`);
  }
  await writeFile(file('products.json'), JSON.stringify(products));
}

if (!(await isRecent('products.json'))) await fetchLists();

const have = new Set();
const cached = await readFile(file('details.ndjson'), 'utf8').catch(() => '');
for (const line of cached.split('\n')) {
  const row = line && JSON.parse(line);
  if (row.traits) have.add(row.id); // one saved by an older version of this script is fetched again
}
const sets = JSON.parse(await readFile(file('sets-en.json'), 'utf8'));
const todo = sets.flatMap((s) => s.cards.map((c) => c.id)).filter((id) => !have.has(id));
console.log(`${have.size} card details cached, ${todo.length} to fetch`);
let done = 0;
let failed = 0;
await pace(todo, { gap: 70, width: 12 }, async (id) => {
  try {
    const c = await getJson(`${TCGDEX}/en/cards/${encodeURIComponent(id)}`);
    if (c) {
      const row = { id: c.id, name: c.name, rarity: c.rarity ?? null, traits: traitsOf(c), legacy: legacyPricing(c.pricing), variants: (c.variants_detailed || []).map(trimVariant) };
      await appendFile(file('details.ndjson'), JSON.stringify(row) + '\n');
    }
  } catch (err) {
    failed += 1;
    console.error(err.message);
  }
  done += 1;
  if (done % 1000 === 0) console.log(`${done}/${todo.length}`);
});
console.log(`Finished: ${done - failed} fetched, ${failed} failed`);
