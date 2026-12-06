// Cloudflare Worker: serves /api/* and leaves everything else to the static
// web build (see wrangler.jsonc). Secrets such as XAI_API_KEY reach the shared
// code through process.env via the nodejs_compat flag.
import * as portfolios from './portfolios.js';
import * as routes from './routes.js';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
  'access-control-allow-headers': 'content-type, x-portfolio-key',
};

const json = ([status, body]) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...CORS } });

const MAX_BODY = 12 * 1024 * 1024;
const MAX_PORTFOLIO_BODY = 2 * 1024 * 1024;

// Shared portfolios live in Workers KV.
const kvStore = (kv) => ({
  get: (key) => kv.get(key),
  getBytes: (key) => kv.get(key, 'arrayBuffer'),
  put: (key, value) => kv.put(key, value),
  putBytes: (key, bytes) => kv.put(key, bytes),
  delete: (key) => kv.delete(key),
});

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

// A shared portfolio link (/p/<id>) is the web app with a title, description and picture
// filled in, so the link shows a proper preview when it is posted or sent in a message.
async function sharePage(request, env, id) {
  const page = await env.ASSETS.fetch(new Request(new URL('/', request.url), { headers: request.headers }));
  const portfolio = env.PORTFOLIOS ? await portfolios.read(kvStore(env.PORTFOLIOS), id).catch(() => null) : null;
  if (!portfolio) return page;
  const origin = new URL(request.url).origin;
  const title = `${portfolio.name}’s Pokémon card portfolio: ${usd.format(portfolio.total)}`;
  const description = `${portfolio.cards} card${portfolio.cards === 1 ? '' : 's'} worth ${usd.format(portfolio.total)} at market price. See the whole portfolio on Pokey Fire.`;
  const tags = [
    ['property', 'og:type', 'website'],
    ['property', 'og:site_name', 'Pokey Fire'],
    ['property', 'og:title', title],
    ['property', 'og:description', description],
    ['property', 'og:url', `${origin}/p/${id}`],
    ['name', 'twitter:title', title],
    ['name', 'twitter:description', description],
    // People share these with friends; they are not meant to be found through search.
    ['name', 'robots', 'noindex'],
  ];
  if (portfolio.hasPoster) {
    const image = `${origin}/api/portfolios/${id}/poster.jpg?v=${Date.parse(portfolio.updatedAt)}`;
    tags.push(['property', 'og:image', image], ['property', 'og:image:width', '1200'], ['property', 'og:image:height', '630'], ['name', 'twitter:card', 'summary_large_image'], ['name', 'twitter:image', image]);
  }
  const html = tags.map(([attr, key, value]) => `<meta ${attr}="${key}" content="${escapeHtml(value)}" />`).join('');
  const rewritten = new HTMLRewriter()
    .on('title', { element: (el) => void el.setInnerContent(title) })
    .on('meta[name="description"]', { element: (el) => void el.setAttribute('content', description) })
    .on('head', { element: (el) => void el.append(html, { html: true }) })
    .transform(page);
  const headers = new Headers(rewritten.headers);
  headers.set('cache-control', 'no-cache');
  return new Response(rewritten.body, { status: rewritten.status, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    const shared = pathname.match(new RegExp(`^/p/(${portfolios.ID_PATTERN})/?$`));
    if (shared && request.method === 'GET') return sharePage(request, env, shared[1]);
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    if (pathname === '/api/health' && request.method === 'GET') return json(routes.health());
    if (pathname === '/api/search' && request.method === 'GET') return json(await routes.search(url.searchParams.get('q')));
    const cardMatch = pathname.match(/^\/api\/cards\/([^/]+)$/);
    if (cardMatch && request.method === 'GET') return json(await routes.card(decodeURIComponent(cardMatch[1])));

    if (pathname === '/api/identify' && request.method === 'POST') {
      // Each scan spends xAI credit, so cap scans per visitor.
      const ip = request.headers.get('cf-connecting-ip') || 'unknown';
      if (env.IDENTIFY_LIMITER) {
        const { success } = await env.IDENTIFY_LIMITER.limit({ key: ip });
        if (!success) return json([429, { error: 'Too many scans in a short time. Wait a minute and try again.' }]);
      }
      if (Number(request.headers.get('content-length') || 0) > MAX_BODY) return json([413, { error: 'Photo is too large.' }]);
      let body;
      try {
        body = await request.json();
      } catch {
        return json([400, { error: 'Invalid JSON body.' }]);
      }
      return json(await routes.identify(body));
    }

    if (pathname.startsWith('/api/portfolios')) {
      if (!env.PORTFOLIOS) return json([503, { error: 'Portfolio sharing is not set up on this server.' }]);
      const store = kvStore(env.PORTFOLIOS);
      const one = pathname.match(new RegExp(`^/api/portfolios/(${portfolios.ID_PATTERN})(/poster\\.jpg)?$`));
      if (pathname === '/api/portfolios' && request.method === 'POST') {
        const ip = request.headers.get('cf-connecting-ip') || 'unknown';
        if (env.SHARE_LIMITER) {
          const { success } = await env.SHARE_LIMITER.limit({ key: ip });
          if (!success) return json([429, { error: 'Too many shares in a short time. Wait a minute and try again.' }]);
        }
        let body;
        try {
          const raw = await request.text();
          if (raw.length > MAX_PORTFOLIO_BODY) return json([413, { error: 'This portfolio is too large to share.' }]);
          body = JSON.parse(raw);
        } catch {
          return json([400, { error: 'Invalid JSON body.' }]);
        }
        return json(await portfolios.save(store, body));
      }
      if (one?.[2] && request.method === 'GET') {
        const bytes = await portfolios.poster(store, one[1]);
        if (!bytes) return new Response(null, { status: 404, headers: CORS });
        return new Response(bytes, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=3600', ...CORS } });
      }
      if (one && !one[2] && request.method === 'GET') return json(await portfolios.get(store, one[1]));
      if (one && !one[2] && request.method === 'DELETE') return json(await portfolios.remove(store, one[1], request.headers.get('x-portfolio-key')));
    }
    return json([404, { error: 'Not found.' }]);
  },
};
