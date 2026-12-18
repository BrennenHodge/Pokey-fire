// Thin client for the free TCGdex API (https://tcgdex.dev): the details of one English card, for what
// the static catalogue doesn't hold (illustrator, HP, types) and for cards newer than it.
import { boundedCache } from './prices/cache.js';
import { fetchOk } from './prices/fetch.js';

const BASE = 'https://api.tcgdex.net/v2/en';
const cache = boundedCache({ max: 400, ttl: 30 * 60 * 1000 });

// A 404 is remembered as null; while TCGdex is down, cards already looked up keep working.
const get = (services, path, visitor) =>
  cache.get(services, path, async () => {
    // It's a free service: however many visitors ask, we don't hammer it, and no visitor gets all of it.
    if (visitor && !(await services.limit('visitor_lookup', visitor))) throw new Error('too many card lookups by one visitor');
    if (!(await services.limit('lookup', 'tcgdex'))) throw new Error('too many card lookups');
    const res = await fetchOk(BASE + path, { timeout: 8000 });
    return res.ok ? res.json() : null;
  });

/** A card as TCGdex has it, or null if there is no such (physical) card. */
export async function cardDetail(services, id, visitor) {
  const card = await get(services, `/cards/${encodeURIComponent(id)}`, visitor);
  if (!card) return null;
  // TCG Pocket is a digital-only game; its cards have no market value.
  if (card.image) return card.image.includes('/tcgp/') ? null : card;
  const set = await get(services, `/sets/${encodeURIComponent(card.set.id)}`, visitor);
  return set?.serie?.id === 'tcgp' ? null : card;
}

export const forgetCards = cache.clear;
