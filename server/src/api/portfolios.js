// Shared portfolio links: /api/portfolios, and the /p/<id> page people open.
import { appPage, HttpError, readJson, slowDown } from '../http.js';
import * as portfolios from '../portfolios.js';
import { randomId, sha256 } from '../secrets.js';

const MAX_BODY = 2 * 1024 * 1024;
const MAX_REPORT_BODY = 8 * 1024;
const MAX_REPORTS = 20;
const FLAG_AFTER = 3;
const DAY_SECONDS = 24 * 60 * 60;

async function save({ request, services, ip }) {
  await slowDown(services, 'share', ip);
  const body = await readJson(request, MAX_BODY);
  if (!body.id && !(await services.budget.take('links', ip))) throw new HttpError(429, 'You can’t make more links today. Please try again tomorrow.', 'daily-limit');
  return portfolios.save(services.kv, body);
}

async function poster({ params, services }) {
  const bytes = await portfolios.poster(services.kv, params.id);
  if (!bytes) throw new HttpError(404, 'Not found.');
  return new Response(bytes, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=300', 'x-robots-tag': 'noindex' } });
}

// Reports wait in the database under report/<portfolio id>/ for a person to look at with
// scripts/status.mjs (the README says how to take a page down). Each visitor gets one a day for each
// page, and a page that several complain about loses its preview picture in the meantime.
async function report({ params, request, services, ip }) {
  await slowDown(services, 'share', ip);
  const { reason } = await readJson(request, MAX_REPORT_BODY);
  if (!(await portfolios.read(services.kv, params.id))) throw new HttpError(404, 'This portfolio link is no longer shared.', 'not-shared');
  const visitor = `reported:${await sha256(`${params.id} ${ip}`)}`;
  if (await services.kv.get(visitor)) return [200, { reported: true }];
  await services.kv.put(visitor, '1', { ttl: DAY_SECONDS });
  const folder = `report/${params.id}/`;
  const before = (await services.blobs.list(folder)).length;
  if (before + 1 === FLAG_AFTER) await portfolios.flag(services.kv, params.id);
  if (before < MAX_REPORTS) {
    await services.blobs.put(folder + randomId(10), JSON.stringify({ reason: portfolios.plainText(reason, 500), at: new Date().toISOString() }));
  }
  return [200, { reported: true }];
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

function shareTags(portfolio, origin) {
  const { id, name, cards } = portfolio;
  const total = usd.format(Number(portfolio.total) || 0);
  const title = `${name}’s Pokémon card portfolio: ${total}`;
  const description = `${cards} card${cards === 1 ? '' : 's'} worth ${total}. See the whole portfolio on Poke Fire.`;
  const tags = [
    ['property', 'og:type', 'website'],
    ['property', 'og:site_name', 'Poke Fire'],
    ['property', 'og:title', title],
    ['property', 'og:description', description],
    ['property', 'og:url', `${origin}/p/${id}`],
    ['name', 'twitter:title', title],
    ['name', 'twitter:description', description],
  ];
  if (portfolio.hasPoster) {
    const image = `${origin}/api/portfolios/${id}/poster.jpg?v=${Date.parse(portfolio.updatedAt)}`;
    tags.push(['property', 'og:image', image], ['property', 'og:image:width', '1200'], ['property', 'og:image:height', '630'], ['name', 'twitter:card', 'summary_large_image'], ['name', 'twitter:image', image]);
  }
  return { title, description, tags };
}

// The pictures the page shows first (src/portfolio.js, portfolioStats' `finest`), fetched while the app loads.
const firstPictures = (items, count = 3) =>
  [...items]
    .filter((i) => i.image)
    .sort((a, b) => b.price - a.price)
    .slice(0, count)
    .map((i) => `<link rel="preload" as="image" href="${escapeHtml(i.image)}" />`)
    .join('');

// The portfolio itself, so the app shows it without asking the server again (src/screens/sharedPortfolio.js).
// JSON can't end the script early: every < is written as \u003c.
const inlineData = (portfolio) => `<script type="application/json" id="pf-portfolio">${JSON.stringify(portfolio).replace(/</g, '\\u003c')}</script>`;

// A shared link is the web app with a title, description and picture filled in, so it shows a
// proper preview when it is posted or sent in a message. The cards come with it, for the app to show at once.
async function sharePage({ params, url, services }) {
  const portfolio = await portfolios.read(services.kv, params.id).catch((err) => {
    console.error('portfolio not read', err);
    return null;
  });
  // People share these with friends; they are not meant to be found through search.
  let head = '<meta name="robots" content="noindex" />';
  if (portfolio) {
    const { tags } = shareTags(portfolio, url.origin);
    head += tags.map(([attr, key, value]) => `<meta ${attr}="${key}" content="${escapeHtml(value)}" />`).join('');
    head += firstPictures(portfolio.items) + inlineData(portfolio);
  }
  return appPage(services, {
    status: portfolio ? 200 : 404,
    edit(html) {
      if (portfolio) {
        const { title, description } = shareTags(portfolio, url.origin);
        html = html
          .replace(/<meta (property="og:|name="twitter:)[^>]*>\s*/g, '')
          .replace(/<title>.*?<\/title>/s, () => `<title>${escapeHtml(title)}</title>`)
          .replace(/(<meta name="description" content=")[^"]*"/, (_match, start) => `${start}${escapeHtml(description)}"`);
      }
      return html.replace('</head>', () => `${head}</head>`);
    },
  });
}

export const routes = [
  { method: 'POST', path: '/api/portfolios', handler: save },
  { method: 'GET', path: '/api/portfolios/:id', handler: ({ params, services }) => portfolios.get(services.kv, params.id) },
  {
    method: 'DELETE',
    path: '/api/portfolios/:id',
    handler: ({ params, request, services }) => portfolios.remove(services.kv, params.id, request.headers.get('x-portfolio-key')),
  },
  { method: 'GET', path: '/api/portfolios/:id/poster.jpg', handler: poster },
  { method: 'POST', path: '/api/portfolios/:id/report', handler: report },
  { method: 'GET', path: '/p/:id', handler: sharePage },
];
