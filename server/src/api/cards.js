// Searching the catalogue and looking up cards and prices.
import { isJapanese, search } from '../../../shared/search.js';
import { findVariant } from '../../../shared/variants.js';
import { getCard, historyFor, loadIndex, pricesFor } from '../catalogue.js';
import { HttpError, readJson, slowDown } from '../http.js';

const PAGE = 30;
const MAX_IDS = 100;
// "sv03.5-199", "exu-!", "jp-716756"
const CARD_ID = /^(?=.{3,40}$)[A-Za-z0-9][\w.+-]*-[\w.!?%+-]+$/;
// Prices change once a day.
const SHORT_CACHE = { 'cache-control': 'public, max-age=300' };

const notFound = () => new HttpError(404, 'Card not found.', 'not-found');
const isId = (id) => typeof id === 'string' && CARD_ID.test(id);

async function cardOr404({ services, ip }, id, { quick = false } = {}) {
  if (!isId(id)) throw notFound();
  let card;
  try {
    card = await getCard(services, id, { quick, visitor: ip });
  } catch (err) {
    console.error('card lookup failed', err);
    throw new HttpError(502, 'Card lookup is unavailable right now. Please try again.', 'lookup-failed');
  }
  if (!card) throw notFound();
  return card;
}

async function searchCards({ query, services }) {
  const q = (query.get('q') || '').trim().slice(0, 100);
  if (q.length < 2) return [200, { results: [], total: 0 }];
  // Only Japanese cards have Japanese names.
  const lang = query.get('lang') === 'ja' || isJapanese(q) ? 'ja' : 'en';
  const offset = Math.max(0, Math.trunc(Number(query.get('offset'))) || 0);
  return [200, search(await loadIndex(services, lang), q, { lang, offset, limit: PAGE }), SHORT_CACHE];
}

async function prices({ request, ip, services }) {
  const { ids } = await readJson(request, 16 * 1024);
  if (!Array.isArray(ids) || ids.length > MAX_IDS) throw new HttpError(400, `Send a list of up to ${MAX_IDS} card ids.`, 'bad-ids');
  const wanted = [...new Set(ids.filter((id) => typeof id === 'string'))];
  const result = await pricesFor(services, wanted.filter(isId), { visitor: ip });
  return [200, { ...result, missing: [...result.missing, ...wanted.filter((id) => !isId(id))] }];
}

async function history(context) {
  const { params, query, services } = context;
  let key = query.get('variant') || '';
  // Keys saved by older versions of the app don't name the product.
  if (!key.startsWith('tp-')) key = findVariant((await cardOr404(context, params.id)).prices.variants, key)?.key || '';
  const points = isId(params.id) ? await historyFor(services, params.id, key) : [];
  return [200, { points, source: points.length ? 'tcgplayer' : null }, SHORT_CACHE];
}

const limited = (handler) => async (context) => {
  await slowDown(context.services, 'cards', context.ip);
  return handler(context);
};

export const routes = [
  { method: 'GET', path: '/api/search', handler: limited(searchCards) },
  { method: 'GET', path: '/api/cards/:id', handler: limited(async (context) => [200, { card: await cardOr404(context, context.params.id, { quick: context.query.get('quick') === '1' }) }, SHORT_CACHE]) },
  { method: 'POST', path: '/api/cards/prices', handler: limited(prices) },
  { method: 'GET', path: '/api/cards/:id/history', handler: limited(history) },
];
