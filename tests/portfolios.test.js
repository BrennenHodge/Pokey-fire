import { beforeEach, describe, expect, test, vi } from 'vitest';
import { routes } from '../server/src/api/portfolios.js';
import { router } from '../server/src/http.js';
import { memoryServices } from '../server/src/services/memory.js';

const handle = router(routes);
const YEAR = 365 * 24 * 60 * 60 * 1000;
const PAGE = '<html><head><title>Poke Fire</title><meta name="description" content="Scan cards." /><meta property="og:title" content="The app" /><meta name="twitter:card" content="summary" /></head><body></body></html>';
// The start and end of a JPEG: an APP0 segment, then one with the size.
const jpeg = (width, height) => {
  const size = [8, height >> 8, height & 255, width >> 8, width & 255];
  return `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xc0, 0, 11, ...size, 1, 1, 0x11, 0, 0xff, 0xd9]).toString('base64')}`;
};
const JPEG = jpeg(1200, 630);
const card = (over) => ({ cardId: 'base1-4', name: 'Charizard', setName: 'Base Set', number: '4', image: 'https://assets.tcgdex.net/en/base/base1/4/low.webp', quantity: 2, price: 100.5, ...over });

let services;
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  services = memoryServices({ assets: { '/': PAGE } });
});

const send = (method, path, body, headers) =>
  handle(new Request(`https://example.test${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), services);
async function call(...args) {
  const res = await send(...args);
  return { status: res.status, ...(await res.json()) };
}
const share = (over) => call('POST', '/api/portfolios', { name: 'Ash', items: [card()], ...over });
const open = (id) => call('GET', `/api/portfolios/${id}`);

describe('sharing', () => {
  test('makes a link anyone can read, without the owner’s key', async () => {
    const { status, id, key } = await share();
    expect(status).toBe(200);
    expect(id).toMatch(/^[a-z0-9]{10}$/);
    expect(key).toMatch(/^[a-z0-9]{32}$/);
    const { portfolio } = await open(id);
    expect(portfolio).toMatchObject({ id, name: 'Ash', total: 201, cards: 2, hasPoster: false });
    expect(JSON.stringify(portfolio)).not.toMatch(/key/i);
  });

  test.each([['', 'A collector'], [undefined, 'A collector'], ['Al', 'Al'], ['<b>Misty</b>', 'bMisty/b']])('name %j shows as %j', async (name, shown) => {
    expect((await open((await share({ name })).id)).portfolio.name).toBe(shown);
  });

  test.each([undefined, [], 'cards', [null, 3, {}], Array(2001).fill(card())])('refuses cards %#', async (items) => {
    expect((await share({ items })).status).toBe(400);
  });

  test('totals are always numbers', async () => {
    const odd = [{ price: 'NaN' }, { price: null }, { price: -5 }, { price: 1e12 }, { price: {} }, { quantity: 'x' }, { quantity: -1 }, { quantity: 1e9 }];
    const { portfolio } = await open((await share({ items: odd.map(card) })).id);
    expect(portfolio.total).toBe(5 * 0 + 3 * 100.5);
    expect(portfolio.cards).toBe(5 * 2 + 3);
  });

  test('only shows card pictures from the catalogue', async () => {
    const images = [card().image, 'https://tcgplayer-cdn.tcgplayer.com/product/716756_200w.jpg', 'https://evil.test/a.png', 'https://assets.tcgdex.net.evil.test/a.png', 'https://assets.tcgdex.net/"onload=.png'];
    const { portfolio } = await open((await share({ items: images.map((image) => card({ image })) })).id);
    expect(portfolio.items.map((i) => Boolean(i.image))).toEqual([true, true, false, false, false]);
  });

  test('refuses more than 2 MB, and too many in a minute', async () => {
    expect((await share({ poster: 'x'.repeat(2.1 * 1024 * 1024) })).status).toBe(413);
    services.limit = async (name) => name !== 'share';
    expect(await share()).toMatchObject({ status: 429, code: 'too-fast' });
  });

  test('refuses too many new links in a day, but not changes to one', async () => {
    const { id, key } = await share();
    services.budget.take = async (what) => what !== 'links';
    expect(await share()).toMatchObject({ status: 429, code: 'daily-limit' });
    expect((await share({ id, key })).status).toBe(200);
  });
});

describe('updating', () => {
  test('with the key keeps the link and its start date', async () => {
    const { id, key } = await share();
    const before = (await open(id)).portfolio;
    expect(await share({ id, key, name: 'Brock', items: [card({ quantity: 1 })] })).toMatchObject({ status: 200, id, key });
    expect((await open(id)).portfolio).toMatchObject({ name: 'Brock', total: 100.5, createdAt: before.createdAt });
  });

  test.each(['wrong', undefined, '', { length: 1 }])('with the key %j changes nothing and makes no second link', async (key) => {
    const { id } = await share();
    const put = vi.spyOn(services.kv, 'put');
    expect(await share({ id, key, name: 'Thief' })).toMatchObject({ status: 403, code: 'not-owner' });
    expect(put).not.toHaveBeenCalled();
    expect((await open(id)).portfolio.name).toBe('Ash');
  });

  test('a link that is gone is a 404, so the app can offer a new one', async () => {
    expect(await share({ id: 'aaaaaaaaaa', key: 'k' })).toMatchObject({ status: 404, code: 'not-shared' });
  });

  test('a link lasts a year from its last update', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { id, key } = await share();
    vi.setSystemTime(Date.now() + YEAR - 1000);
    await share({ id, key });
    vi.setSystemTime(Date.now() + YEAR - 1000);
    expect((await open(id)).status).toBe(200);
    vi.setSystemTime(Date.now() + 2000);
    expect((await open(id)).status).toBe(404);
    vi.useRealTimers();
  });
});

describe('turning a link off', () => {
  const stop = (id, key) => call('DELETE', `/api/portfolios/${id}`, undefined, { 'x-portfolio-key': key });

  test('takes the owner’s key, and the page is gone at once', async () => {
    const { id, key } = await share({ poster: JPEG });
    expect(await stop(id, 'wrong')).toMatchObject({ status: 403 });
    expect((await open(id)).status).toBe(200);
    expect(await stop(id, key)).toEqual({ status: 200, removed: true });
    expect((await open(id)).status).toBe(404);
    expect((await send('GET', `/api/portfolios/${id}/poster.jpg`)).status).toBe(404);
    expect((await send('GET', `/p/${id}`)).status).toBe(404);
    expect((await share({ id, key })).status).toBe(404);
  });

  test.each(['aaaaaaaaaa', 'NOT-AN-ID', 'a%2Fb'])('a link that isn’t there: %s', async (id) => {
    expect(await stop(id, 'k')).toMatchObject({ status: 404, code: 'not-shared' });
  });
});

describe('preview picture', () => {
  test('is served as the JPEG that was sent', async () => {
    const { id } = await share({ poster: JPEG });
    const res = await send('GET', `/api/portfolios/${id}/poster.jpg`);
    expect([res.status, res.headers.get('content-type')]).toEqual([200, 'image/jpeg']);
    expect([...new Uint8Array(await res.arrayBuffer())].slice(0, 3)).toEqual([0xff, 0xd8, 0xff]);
  });

  test.each(['data:image/svg+xml;base64,AAAA', 'data:image/jpeg;base64,AAAA', 'data:image/jpeg;base64,A', jpeg(1080, 1350), JPEG.slice(0, -4), 42])('ignores %j', async (poster) => {
    const { id, status } = await share({ poster });
    expect(status).toBe(200);
    expect((await send('GET', `/api/portfolios/${id}/poster.jpg`)).status).toBe(404);
  });
});

describe('reporting', () => {
  const report = (id, body = { reason: 'Rude <name>' }) => call('POST', `/api/portfolios/${id}/report`, body);

  test('keeps the reason and no details about who sent it', async () => {
    const { id } = await share();
    expect(await report(id)).toEqual({ status: 200, reported: true });
    const [key] = await services.blobs.list(`report/${id}/`);
    expect(JSON.parse(await services.blobs.get(key))).toEqual({ reason: 'Rude name', at: expect.any(String) });
  });

  test('is limited', async () => {
    const { id } = await share();
    const from = (ip) => call('POST', `/api/portfolios/${id}/report`, { reason: 'Rude' }, { 'cf-connecting-ip': ip });
    for (let n = 0; n < 25; n++) expect((await from(`1.1.1.${n}`)).status).toBe(200);
    expect(await services.blobs.list(`report/${id}/`)).toHaveLength(20);
    expect((await report('aaaaaaaaaa')).status).toBe(404);
    expect((await report(id, { reason: 'x'.repeat(9000) })).status).toBe(413);
    services.limit = async () => false;
    expect((await report(id)).status).toBe(429);
  });
});

test('a page several people report loses its preview picture; one person can’t do that', async () => {
  const { id, key } = await share({ poster: JPEG });
  const report = (ip) => call('POST', `/api/portfolios/${id}/report`, { reason: 'Rude' }, { 'cf-connecting-ip': ip });
  for (let n = 0; n < 5; n++) expect((await report('1.1.1.1')).status).toBe(200);
  expect(await services.blobs.list(`report/${id}/`)).toHaveLength(1);
  expect((await open(id)).portfolio.hasPoster).toBe(true);
  await report('2.2.2.2');
  await report('3.3.3.3');
  expect((await open(id)).portfolio).toMatchObject({ name: 'Ash', hasPoster: false });
  await share({ id, key, poster: JPEG });
  expect((await open(id)).portfolio.hasPoster).toBe(false);
});

describe('the page behind a link', () => {
  const page = async (id) => {
    const res = await send('GET', `/p/${id}`);
    return { res, html: await res.text() };
  };

  test('describes the portfolio, safely, and stays out of search engines', async () => {
    const { id } = await share({ name: '"$&\'Ash', poster: JPEG });
    const { res, html } = await page(id);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-cache');
    expect(html).toContain('<title>&#34;$&#38;&#39;Ash’s Pokémon card portfolio: $201.00</title>');
    expect(html).toContain('<meta name="description" content="2 cards worth $201.00.');
    expect(html).toContain(`<meta property="og:image" content="https://example.test/api/portfolios/${id}/poster.jpg?v=`);
    expect(html).not.toContain('The app');
    expect(html).toContain('<meta name="robots" content="noindex" />');
  });

  test('comes with the portfolio and its first pictures, so the app needn’t ask again', async () => {
    const { id } = await share({ name: 'Ash</script><script>alert(1)</script>' });
    const { html } = await page(id);
    const [, json] = html.match(/<script type="application\/json" id="pf-portfolio">(.*?)<\/script>/);
    expect(json).not.toContain('<');
    const portfolio = JSON.parse(json);
    expect(portfolio).toMatchObject({ id, items: expect.any(Array) });
    expect(portfolio.keyHash).toBeUndefined();
    expect(html.match(/<link rel="preload" as="image"/g)?.length ?? 0).toBe(portfolio.items.filter((i) => i.image).slice(0, 3).length);
  });

  test('is still the app when the link is gone', async () => {
    const { res, html } = await page('aaaaaaaaaa');
    expect(res.status).toBe(404);
    expect(html).toContain('<title>Poke Fire</title>');
    expect(html).toContain('noindex');
  });

  test('is still the app when storage is down', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    services.kv.get = () => Promise.reject(new Error('down'));
    expect((await page('aaaaaaaaaa')).html).toContain('<title>Poke Fire</title>');
  });
});
