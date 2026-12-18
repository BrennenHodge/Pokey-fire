// Request plumbing shared by every API route: the router, body reading and JSON answers.
import { BASE_HEADERS, pageHeaders } from './security.js';

/** Throw this to answer with a message that is safe to show people. */
export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, HEAD, POST, DELETE, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, x-device, x-portfolio-key',
  'access-control-expose-headers': 'retry-after',
  'access-control-max-age': '86400',
};

function jsonResponse(status, body, headers = {}) {
  const all = { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers };
  if (body?.retryAfter) all['retry-after'] = String(body.retryAfter);
  return new Response(JSON.stringify(body), { status, headers: all });
}

const errorResponse = (err) => jsonResponse(err.status, err.code ? { error: err.message, code: err.code } : { error: err.message });

// Counts the bytes that actually arrive: a content-length header can be missing or wrong.
export async function readText(request, maxBytes) {
  const tooLarge = () => new HttpError(413, 'That’s too much to send at once.', 'too-large');
  if (Number(request.headers.get('content-length')) > maxBytes) throw tooLarge();
  if (!request.body) return '';
  const decoder = new TextDecoder();
  const reader = request.body.getReader();
  let text = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > maxBytes) {
      reader.cancel().catch(() => {});
      throw tooLarge();
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** The request's JSON body, which must be an object of at most `maxBytes`. */
export async function readJson(request, maxBytes) {
  const text = await readText(request, maxBytes);
  let body;
  try {
    body = JSON.parse(text);
  } catch {}
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'That request couldn’t be read.', 'bad-json');
  return body;
}

/** Refuses a visitor who asks too often. The limits are in wrangler.jsonc. */
export async function slowDown(services, limiter, key) {
  if (!(await services.limit(limiter, key))) throw new HttpError(429, 'Too many tries. Wait a minute and try again.', 'too-fast');
}

// One home connection can own a whole IPv6 /56, so those count as one visitor.
function visitorIp(request) {
  const ip = request.headers.get('cf-connecting-ip');
  if (!ip) return 'unknown';
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [head, tail = ''] = ip.split('::');
  const start = head.split(':').filter(Boolean);
  const end = tail.split(':').filter(Boolean);
  const groups = ip.includes('::') ? [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill('0'), ...end] : start;
  const network = Math.floor(parseInt(groups[3], 16) / 256) * 256;
  return `${[...groups.slice(0, 3), network.toString(16)].join(':')}::/56`;
}

const DEVICE = /^[a-z0-9]{16,40}$/;

// '/api/cards/:id' matches '/api/cards/anything' and names the part `id`.
function matcher(path) {
  const pattern = path.replace(/[.]/g, '\\$&').replace(/:(\w+)/g, '(?<$1>[^/]+)');
  const regex = new RegExp(`^${pattern}/?$`);
  return (pathname) => regex.exec(pathname);
}

function decodeParams(groups = {}) {
  try {
    return Object.fromEntries(Object.entries(groups).map(([name, value]) => [name, decodeURIComponent(value)]));
  } catch {
    throw new HttpError(400, 'That address isn’t valid.', 'bad-address');
  }
}

async function runRoute(route, match, request, url, services) {
  const device = request.headers.get('x-device');
  const result = await route.handler({
    request,
    url,
    params: decodeParams(match.groups),
    query: url.searchParams,
    ip: visitorIp(request),
    device: DEVICE.test(device) ? device : null,
    services,
  });
  return result instanceof Response ? result : jsonResponse(...result);
}

/**
 * The app's page, changed by `edit(html)` if given, with its security headers (public/_headers only covers
 * the files Cloudflare serves without the Worker).
 */
export async function appPage(services, { edit = (html) => html, status = 200 } = {}) {
  const page = await services.asset('/');
  const html = edit(await page.text());
  // The app's own page headers, except the ones that describe the file it came from.
  const headers = new Headers(page.headers);
  for (const name of ['etag', 'last-modified', 'content-length', 'content-encoding']) headers.delete(name);
  for (const [name, value] of Object.entries(pageHeaders(html))) headers.set(name, value);
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('cache-control', 'no-cache');
  return new Response(html, { status, headers });
}

// Any address without a file is the app's own page, but only for a person opening it. A script from before
// the last deploy must be a 404: a page in its place would be cached as that script for a year.
async function staticFile(request, path, services) {
  const response = await services.asset(path);
  if (response.status !== 404) return response;
  const wantsPage = request.headers.get('accept')?.includes('text/html') && !/\.[a-z]\w*$/i.test(path);
  return wantsPage ? appPage(services) : new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
}

/** Turns a list of routes into handle(request, services) -> Response. Anything else is a static file. */
export function router(routes) {
  const table = routes.map((route) => ({ ...route, match: matcher(route.path) }));

  return async function handle(request, services) {
    const started = Date.now();
    const url = new URL(request.url);
    const isApi = url.pathname === '/api' || url.pathname.startsWith('/api/');
    if (isApi && request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    const method = request.method === 'HEAD' ? 'GET' : request.method;
    const matches = table.map((route) => ({ route, match: route.match(url.pathname) })).filter(({ match }) => match);
    const found = matches.find(({ route }) => route.method === method);
    let response;
    try {
      if (found) response = await runRoute(found.route, found.match, request, url, services);
      else if (matches.length || (!isApi && method !== 'GET')) {
        const allow = matches.length ? matches.map(({ route }) => route.method).join(', ') : 'GET';
        response = jsonResponse(405, { error: 'That isn’t allowed here.' }, { allow });
      } else if (isApi) response = jsonResponse(404, { error: 'Not found.' });
      else response = await staticFile(request, url.pathname, services);
    } catch (err) {
      if (!(err instanceof HttpError)) console.error('request failed', found?.route.path, err);
      response = errorResponse(err instanceof HttpError ? err : new HttpError(500, 'Something went wrong on our side. Please try again.'));
    }

    // The route, never the address itself: addresses hold search words and link ids.
    if (isApi) console.log(JSON.stringify({ method: request.method, route: found?.route.path ?? null, status: response.status, ms: Date.now() - started }));
    if (!isApi && request.method !== 'HEAD') return response;
    const headers = new Headers(response.headers);
    if (isApi) for (const [name, value] of Object.entries({ ...CORS, ...BASE_HEADERS })) headers.set(name, value);
    return new Response(request.method === 'HEAD' ? null : response.body, { status: response.status, headers });
  };
}
