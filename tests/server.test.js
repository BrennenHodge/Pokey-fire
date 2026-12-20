import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { routes as configRoutes } from '../server/src/api/config.js';
import { HttpError, readJson, router } from '../server/src/http.js';
import { randomId, sameHash } from '../server/src/secrets.js';
import { cloudflareServices } from '../server/src/services/cloudflare.js';
import { memoryServices } from '../server/src/services/memory.js';
import { nodeServices } from '../server/src/services/node.js';

const GENERIC = 'Something went wrong on our side. Please try again.';
const ask = (path, init) => new Request(`https://example.test${path}`, init);

let logged;
beforeEach(() => {
  logged = { log: vi.spyOn(console, 'log').mockImplementation(() => {}), error: vi.spyOn(console, 'error').mockImplementation(() => {}) };
});
afterEach(() => vi.restoreAllMocks());

describe('router', () => {
  const echo = ({ params, query, ip, device }) => [200, { params, q: query.get('q'), ip, device }];
  const handle = router([
    { method: 'GET', path: '/api/cards/:id', handler: echo },
    { method: 'POST', path: '/api/cards/prices', handler: async ({ request }) => [200, await readJson(request, 100)] },
    { method: 'GET', path: '/api/throw', handler: () => { throw new Error('secret detail'); } },
    { method: 'GET', path: '/api/refuse', handler: () => { throw new HttpError(403, 'No entry.', 'nope'); } },
    { method: 'GET', path: '/api/busy', handler: () => [429, { error: 'Slow down.', retryAfter: 30 }] },
    { method: 'GET', path: '/api/raw', handler: () => new Response('raw', { headers: { 'content-type': 'text/plain' } }) },
  ]);
  const services = memoryServices({ assets: { '/': '<html></html>' } });
  const send = (path, init) => handle(ask(path, init), services);
  const body = async (path, init) => (await send(path, init)).json();

  test('decodes the parts of an address', async () => {
    expect(await body('/api/cards/exu-%3F?q=a%20b')).toMatchObject({ params: { id: 'exu-?' }, q: 'a b' });
    expect((await body('/api/cards/abc/')).params).toEqual({ id: 'abc' });
  });

  test('a badly encoded address is a 400, not a crash', async () => {
    const res = await send('/api/cards/%E0%A4%A');
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('bad-address');
  });

  test.each([
    ['abcdefgh12345678', 'abcdefgh12345678'],
    ['ABCDEFGH12345678', null],
    ['short', null],
    ['a'.repeat(41), null],
  ])('device id %s', async (header, device) => {
    expect((await body('/api/cards/x', { headers: { 'x-device': header } })).device).toBe(device);
  });

  test.each([
    ['203.0.113.9', '203.0.113.9'],
    ['2001:db8:1:1234:aaaa:bbbb:cccc:dddd', '2001:db8:1:1200::/56'],
    ['2001:db8:1:2:aaaa:bbbb:cccc:dddd', '2001:db8:1:0::/56'],
    ['2001:db8::1', '2001:db8:0:0::/56'],
    ['::1', '0:0:0:0::/56'],
    ['::ffff:127.0.0.1', '::ffff:127.0.0.1'],
  ])('visitor %s counts as %s', async (ip, key) => {
    expect((await body('/api/cards/x', { headers: { 'cf-connecting-ip': ip } })).ip).toBe(key);
  });

  test('hides what went wrong inside, but shows messages meant for people', async () => {
    const crash = await send('/api/throw');
    expect([crash.status, await crash.json()]).toEqual([500, { error: GENERIC }]);
    expect(logged.error).toHaveBeenCalledOnce();
    const refusal = await send('/api/refuse');
    expect([refusal.status, await refusal.json()]).toEqual([403, { error: 'No entry.', code: 'nope' }]);
    expect(logged.error).toHaveBeenCalledOnce();
  });

  test('unknown addresses, wrong methods and HEAD', async () => {
    expect((await send('/api/nothing')).status).toBe(404);
    expect((await send('/api')).status).toBe(404);
    const wrong = await send('/api/cards/prices', { method: 'PUT' });
    expect([wrong.status, wrong.headers.get('allow')]).toEqual([405, 'GET, POST']);
    expect((await send('/', { method: 'POST' })).status).toBe(405);
    const head = await send('/api/cards/x', { method: 'HEAD' });
    expect([head.status, await head.text(), head.headers.get('content-type')]).toEqual([200, '', 'application/json']);
  });

  test('every API answer can be read by the app on another origin; preflight included', async () => {
    for (const path of ['/api/cards/x', '/api/throw', '/api/nothing', '/api/raw']) {
      const { headers } = await send(path);
      expect(headers.get('access-control-allow-origin')).toBe('*');
      expect(headers.get('x-content-type-options')).toBe('nosniff');
    }
    const preflight = await send('/api/vault/sync', { method: 'OPTIONS' });
    expect(preflight.status).toBe(204);
    for (const header of ['authorization', 'x-device', 'x-portfolio-key', 'content-type']) {
      expect(preflight.headers.get('access-control-allow-headers')).toContain(header);
    }
  });

  test('a limit says when to come back', async () => {
    expect((await send('/api/busy')).headers.get('retry-after')).toBe('30');
  });

  test('other addresses are static files', async () => {
    expect(await (await send('/')).text()).toBe('<html></html>');
  });

  test('an address without a file is the app for a person, and never a page in place of a script', async () => {
    const page = { headers: { accept: 'text/html,application/xhtml+xml' } };
    for (const path of ['/collection', '/card/sv03.5-199', '/set/sv03.5']) expect(await (await send(path, page)).text()).toBe('<html></html>');
    for (const res of [await send('/_expo/static/js/web/old.js', page), await send('/_expo/static/js/web/old.js'), await send('/collection')]) {
      expect([res.status, res.headers.get('cache-control')]).toEqual([404, 'no-store']);
    }
  });

  test('logs the route, not the address', async () => {
    await send('/api/cards/private-id?q=secret', { headers: { 'x-device': 'abcdefgh12345678', 'cf-connecting-ip': '203.0.113.9' } });
    const [line] = logged.log.mock.calls.at(-1);
    expect(JSON.parse(line)).toEqual({ method: 'GET', route: '/api/cards/:id', status: 200, ms: expect.any(Number) });
  });

  describe('JSON bodies', () => {
    const post = (init) => send('/api/cards/prices', { method: 'POST', duplex: 'half', ...init });

    test('reads an object', async () => {
      expect(await (await post({ body: '{"name":"Pokémon"}' })).json()).toEqual({ name: 'Pokémon' });
    });

    test.each(['', '{', 'null', '[]', '"text"', '3'])('refuses %j', async (text) => {
      expect((await post({ body: text })).status).toBe(400);
    });

    test('counts the bytes that arrive, whatever the header says', async () => {
      expect((await post({ body: `"${'x'.repeat(200)}"` })).status).toBe(413);
      expect((await post({ body: `"${'é'.repeat(60)}"` })).status).toBe(413);
      let sent = 0;
      const endless = new ReadableStream({
        pull(controller) {
          sent += 50;
          controller.enqueue(new Uint8Array(50).fill(32));
        },
      });
      expect((await post({ body: endless })).status).toBe(413);
      expect(sent).toBeLessThan(400);
    });
  });
});

describe('services', () => {
  test('kv keeps text and bytes, and forgets on time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { kv } = memoryServices();
    await kv.put('a', 'text', { ttl: 60 });
    await kv.putBytes('b', new Uint8Array([1, 2]));
    expect(await kv.get('a')).toBe('text');
    expect([...(await kv.getBytes('b'))]).toEqual([1, 2]);
    vi.setSystemTime(Date.now() + 61_000);
    expect(await kv.get('a')).toBeNull();
    await kv.delete('b');
    expect(await kv.getBytes('b')).toBeNull();
    vi.useRealTimers();
  });

  test('blobs make their table when first used, and list by prefix', async () => {
    const { blobs } = memoryServices();
    expect(await blobs.get('x')).toBeNull();
    for (const key of ['prices/2', 'prices/1', 'price', 'prices0', 'history/1']) await blobs.put(key, key);
    await blobs.put('prices/1', 'new');
    expect(await blobs.get('prices/1')).toBe('new');
    expect(await blobs.list('prices/')).toEqual(['prices/1', 'prices/2']);
    await blobs.delete('prices/1');
    expect(await blobs.list('prices/')).toEqual(['prices/2']);
    await expect(blobs.put('big', 'x'.repeat(1.9 * 1024 * 1024))).rejects.toThrow('too large');
  });

  test('production settings never include bindings, and an unknown limiter refuses', async () => {
    const env = { XAI_API_KEY: 'k', PORTFOLIOS: {}, SHARE_LIMITER: { limit: async ({ key }) => ({ success: key === 'ok' }) } };
    const services = cloudflareServices(env, {});
    expect(services.vars).toEqual({ XAI_API_KEY: 'k' });
    expect(await services.limit('share', 'ok')).toBe(true);
    expect(await services.limit('share', 'no')).toBe(false);
    expect(await services.limit('mystery', 'ok')).toBe(false);
  });

  test('every rate limiter the code asks for is set up in wrangler.jsonc', () => {
    const root = fileURLToPath(new URL('../', import.meta.url));
    const sources = readdirSync(`${root}server/src`, { recursive: true }).filter((f) => f.endsWith('.js'));
    const code = sources.map((f) => readFileSync(`${root}server/src/${f}`, 'utf8')).join('\n');
    const names = new Set([...code.matchAll(/(?:services\.limit\(|slowDown\([\w.]*services, )'(\w+)'/g)].map((m) => m[1]));
    expect([...names].sort()).toEqual(expect.arrayContaining(['share', 'sync', 'vault']));
    const config = readFileSync(`${root}wrangler.jsonc`, 'utf8');
    for (const name of names) expect(config).toContain(`"${name.toUpperCase()}_LIMITER"`);
  });

  test('the dev server’s files stay inside public/', async () => {
    const folder = fileURLToPath(new URL('../', import.meta.url));
    const { asset } = nodeServices({ dataDir: mkdtempSync(`${tmpdir()}/server-test-`), publicDir: `${folder}public`, vars: {} });
    expect((await asset('/manifest.json')).status).toBe(200);
    for (const path of ['/../package.json', '/%2e%2e/package.json', '/..%5cpackage.json', '/nope']) expect((await asset(path)).status).toBe(404);
  });
});

describe('config', () => {
  const handle = router(configRoutes);
  const get = async (path, services) => (await handle(ask(path), services)).json();

  test('with nothing set up', async () => {
    expect(await get('/api/health', memoryServices())).toEqual({ ok: true, identify: false });
    expect(await get('/api/config', memoryServices())).toEqual({
      identify: false,
      affiliate: { tcgplayer: null, ebay: null },
      billing: null,
      google: null,
      dataVersion: { en: null, ja: null },
      scansPerDay: 100,
    });
  });

  test('with a page where the data should be', async () => {
    expect((await get('/api/config', memoryServices({ assets: { '/data/versions.json': '<html>' } }))).dataVersion).toEqual({ en: null, ja: null });
  });

  test('with everything set up', async () => {
    const services = memoryServices({
      vars: { XAI_API_KEY: 'k', SCANS_PER_DEVICE_PER_DAY: '50', AFFILIATE_EBAY: 'https://e.test/?u={url}', REVENUECAT_WEB_KEY: 'rcb_web' },
      assets: { '/data/versions.json': '{"en":"abc","ja":"def","built":"2026"}' },
    });
    expect(await get('/api/config', services)).toMatchObject({
      identify: true,
      affiliate: { tcgplayer: null, ebay: 'https://e.test/?u={url}' },
      billing: { ios: null, android: null, web: 'rcb_web' },
      dataVersion: { en: 'abc', ja: 'def' },
      scansPerDay: 50,
    });
  });
});

test('ids are the right length, plain, and evenly spread', () => {
  expect(randomId(10)).toMatch(/^[a-z0-9]{10}$/);
  const counts = {};
  for (const ch of randomId(60_000)) counts[ch] = (counts[ch] || 0) + 1;
  expect(Object.keys(counts)).toHaveLength(32);
  for (const n of Object.values(counts)) expect(Math.abs(n - 1875)).toBeLessThan(300);
  expect(sameHash('abc', 'abc')).toBe(true);
  expect(sameHash('abc', 'abd')).toBe(false);
  expect(sameHash('abc', 'abcd')).toBe(false);
});
