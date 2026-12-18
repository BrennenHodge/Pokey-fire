// Cardmarket's public price guide: one 16 MB file a day with every Pokémon product. The nightly sync
// reads it as a stream and keeps only the products our cards point at, so it never has to fit in
// memory, takes one request, and doesn't depend on TCGdex being up.
import { fetchOk } from './fetch.js';

const GUIDE = 'https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_6.json';
const SHARDS = 8;

export const shardOf = (id) => id % SHARDS;
export const shardKey = (shard) => `cardmarket/${shard}`;

const positive = (n) => (typeof n === 'number' && n > 0 ? n : null);

// The "-holo" columns are the reverse holo of a card that also comes without foil.
const rowOf = (p) =>
  [p.trend, p.avg7, p.avg30, p.low, p['trend-holo'], p['avg7-holo'], p['avg30-holo'], p['low-holo']].map(positive);

/** One product's numbers in euros, or null if it has none. `foil` prefers the reverse-holo columns. */
export function cardmarketPrices(row, foil) {
  if (!row) return null;
  const plain = row.slice(0, 4);
  const holo = row.slice(4);
  const usable = (r) => r[0] ?? r[1] ?? r[2];
  const [trend, avg7, avg30, low] = foil ? (usable(holo) ? holo : plain) : usable(plain) ? plain : holo;
  return usable([trend, avg7, avg30]) ? { trend, avg7, avg30, low } : null;
}

/** The figure to quote: the trend, unless it's far from the 30-day average (it misfires on rare sales). */
export function headlineEur({ trend, avg7, avg30 }) {
  if (trend && avg30 && (trend > avg30 * 3 || trend < avg30 / 3)) return avg7 && avg7 < avg30 * 3 && avg7 > avg30 / 3 ? avg7 : avg30;
  return trend ?? avg30 ?? avg7;
}

/** Same numbers from a TCGdex card, where each is an object with Cardmarket's column names. */
export const rowFromTcgdex = (pricing) => (pricing ? rowOf(pricing) : null);

/** Downloads the guide and stores the wanted products (a Set of ids). Returns how many it kept. */
export async function syncCardmarket(services, wanted) {
  const res = await fetchOk(GUIDE, { timeout: 120000 });
  if (!res.ok) throw new Error('Cardmarket’s price guide is missing');
  const shards = Array.from({ length: SHARDS }, () => ({}));
  let asOf = null;
  let kept = 0;
  let rest = '';
  // Each product is a flat {...} object, so a closing brace always ends one.
  const take = (text) => {
    const parts = (rest + text).split('}');
    rest = parts.pop();
    for (const part of parts) {
      asOf ||= part.match(/"createdAt":"([^"]+)"/)?.[1] ?? null;
      const start = part.lastIndexOf('{');
      const id = Number(part.slice(start).match(/"idProduct":(\d+)/)?.[1]);
      if (!wanted.has(id)) continue;
      const row = rowOf(JSON.parse(`${part.slice(start)}}`));
      if (row.every((n) => n == null)) continue;
      shards[shardOf(id)][id] = row;
      kept += 1;
    }
  };
  const decoder = new TextDecoder();
  for await (const chunk of res.body) take(decoder.decode(chunk, { stream: true }));
  if (kept < wanted.size / 2) throw new Error(`Cardmarket’s price guide looks incomplete (${kept} of ${wanted.size} products)`);
  const date = new Date(asOf || Date.now()).toISOString();
  for (const [shard, rows] of shards.entries()) await services.blobs.put(shardKey(shard), JSON.stringify({ asOf: date, rows }));
  return kept;
}
