import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as catalogue from '../server/src/catalogue.js';
import { checkImage, routes } from '../server/src/api/identify.js';
import { router } from '../server/src/http.js';
import { memoryServices } from '../server/src/services/memory.js';

// A small real catalogue: 151 and Base Set, and the Japanese 151.
const set = (id, name, code, total) => ({ id, name, code, codes: [], series: '', serie: '', total, totalAll: total, released: '2023-01-01', logo: null, symbol: null });
const EN = {
  v: 1, lang: 'en', rarities: [],
  sets: [set('sv03.5', '151', 'MEW', 165), set('base1', 'Base Set', 'BS', 102), set('cel25cc', 'Celebrations Classic Collection', 'CCC', 25), set('30th-c', '30th Classic Collection', '30C', 30)],
  cards: [[0, '006', 'Charizard ex', -1, 1], [0, '025', 'Pikachu', -1, 1], [0, '199', 'Charizard ex', -1, 1], [1, '4', 'Charizard', -1, 1], [2, 'CC002', 'Charizard', -1, 1], [3, '001', 'Charizard', -1, 1]],
};
const JA = { v: 1, lang: 'ja', rarities: [], sets: [set('jp-g1', 'Pokemon Card 151', 'SV2a', 165)], cards: [[0, '201', 'Charizard ex', -1, 2, 566544, 'リザードンex']] };

const PRINTINGS = { cards: Object.fromEntries(EN.cards.map(([s, number]) => [`${EN.sets[s].id}-${number}`, []])) };

const ANSWER = {
  is_pokemon_card: true, name: 'Charizard ex', number: '199', set_total: '165', set_code: 'MEW', set_name: '151',
  language: 'en', first_edition: false, shadowless: false, finish: 'holofoil', legible: true,
};
const DEVICE = 'abcdefghij234567';
const handle = router(routes);
const replies = (fields) => () =>
  Response.json({ output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ ...ANSWER, ...fields }) }] }], usage: { cost_in_usd_ticks: 40_000_000 } });

let answer;
let readerCalls;
let photoCount = 0;

// A different photo each time, so one test's reading isn't another's.
const photo = () => `/9j/${Buffer.from(`photo number ${(photoCount += 1)}`).toString('base64')}`;

const services = (more = {}) =>
  memoryServices({ vars: { XAI_API_KEY: 'secret-key' }, assets: { '/data/catalogue-en.json': JSON.stringify(EN), '/data/catalogue-ja.json': JSON.stringify(JA), '/data/printings-en.json': JSON.stringify(PRINTINGS) }, ...more });

async function send(body, s = services()) {
  const request = new Request('http://localhost/api/identify', { method: 'POST', headers: { 'x-device': DEVICE }, body: JSON.stringify(body) });
  const response = await handle(request, s);
  return { status: response.status, headers: response.headers, body: await response.json() };
}

beforeEach(() => {
  catalogue.forgetAll();
  readerCalls = 0;
  answer = replies();
  vi.stubGlobal('fetch', async (url) => {
    if (String(url).startsWith('https://api.x.ai/')) {
      readerCalls += 1;
      return answer();
    }
    if (String(url).includes('tcgdex')) return new Response(null, { status: 404 });
    throw new Error(`unexpected request to ${url}`);
  });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('POST /api/identify', () => {
  it('finds the card and records what it cost', async () => {
    const s = services();
    const { status, body } = await send({ image: photo(), mediaType: 'image/jpeg' }, s);
    expect(status).toBe(200);
    expect(body).toMatchObject({ status: 'sure', reason: null, reading: { name: 'Charizard ex', number: '199', setTotal: 165, setCode: 'MEW', lang: 'en' } });
    expect(body.matches[0]).toMatchObject({ id: 'sv03.5-199', set: { total: 165 }, matchScore: expect.any(Number) });
    expect(await s.budget.status()).toMatchObject({ scans: 1, usd: 0.004 });
  });
  it('still tells first-version apps what they look for', async () => {
    const { body } = await send({ image: photo() });
    expect(body.reading).toMatchObject({ is_pokemon_card: true, name: 'Charizard ex', number: '199', set_total: '165' });
    expect(Array.isArray(body.matches)).toBe(true);
  });
  it('asks when a reprint looks the same', async () => {
    answer = replies({ name: 'Charizard', number: '4', set_total: '102', set_code: '', set_name: 'Base Set' });
    const { body } = await send({ image: photo() });
    expect(body).toMatchObject({ status: 'check', reason: 'several' });
    expect(body.matches.map((c) => c.id)).toEqual(['base1-4', 'cel25cc-CC002', '30th-c-001']);
  });
  it('matches a Japanese card only to a Japanese card', async () => {
    answer = replies({ language: 'ja', number: '201', set_code: 'sv2a' });
    expect((await send({ image: photo() })).body).toMatchObject({ status: 'sure', matches: [{ id: 'jp-566544', lang: 'ja' }] });
  });
  it('takes suggestions from the phone', async () => {
    answer = replies({ name: '', number: '', legible: false });
    const { body } = await send({ image: photo(), candidates: ['sv03.5-025', 'no-such-card', 7, null] });
    expect(body).toMatchObject({ status: 'check', reason: 'unreadable', matches: [{ id: 'sv03.5-025' }] });
  });
  it('says what isn’t a card', async () => {
    answer = replies({ is_pokemon_card: false, name: '', number: '' });
    expect((await send({ image: photo() })).body).toMatchObject({ status: 'none', reason: 'not-a-card', matches: [] });
  });

  it('pays once for the same photo', async () => {
    const s = services();
    const image = photo();
    const [a, b] = await Promise.all([send({ image }, s), send({ image }, s)]);
    const c = await send({ image: `data:image/jpeg;base64,${image}` }, s);
    expect(readerCalls).toBe(1);
    expect(b.body).toEqual(a.body);
    expect(c.body).toEqual(a.body);
    expect((await s.budget.status()).scans).toBe(1);
    expect((await s.budget.status()).results).toEqual({ sure: 1 });
  });
  it('limits how often the same photo is sent', async () => {
    const image = photo();
    await send({ image });
    const s = services({ limit: async (name) => name !== 'identify_ip' });
    const note = vi.spyOn(s.budget, 'note');
    expect(await send({ image }, s)).toMatchObject({ status: 429, body: { code: 'too-fast', retryAfter: 60 } });
    expect(note).not.toHaveBeenCalled();
  });
  it('tries a photo again after a failure', async () => {
    const image = photo();
    answer = () => new Response('{}', { status: 400 });
    expect((await send({ image })).status).toBe(502);
    answer = replies();
    expect((await send({ image })).status).toBe(200);
  });
  it('keeps a paid reading when the catalogue is down', async () => {
    const image = photo();
    const down = services({ assets: {} });
    const { status, body } = await send({ image }, down);
    expect(status).toBe(200);
    expect(body).toMatchObject({ status: 'none', reason: 'catalogue', matches: [], reading: { name: 'Charizard ex', number: '199' } });
    expect((await send({ image })).body.status).toBe('sure');
    expect(readerCalls).toBe(1);
  });

  it('never shows people what the provider said', async () => {
    answer = () => Response.json({ error: 'Incorrect API key secret-key' }, { status: 401 });
    const { status, body } = await send({ image: photo() });
    expect(status).toBe(502);
    expect(body).toEqual({ error: expect.not.stringMatching(/key|xai|401/i), code: 'reader-failed' });
  });
  it('is off without a key', async () => {
    expect(await send({ image: photo() }, services({ vars: {} }))).toMatchObject({ status: 503, body: { code: 'off' } });
  });
  it('stops at the rate limit', async () => {
    const { status, body, headers } = await send({ image: photo() }, services({ limit: async () => false }));
    expect({ status, body }).toMatchObject({ status: 429, body: { code: 'too-fast', retryAfter: 60 } });
    expect(headers.get('retry-after')).toBe('60');
    expect(readerCalls).toBe(0);
  });
  it('counts the address as well as the device', async () => {
    const limit = vi.fn(async (name) => name !== 'identify_ip');
    expect((await send({ image: photo() }, services({ limit }))).status).toBe(429);
    expect(limit).toHaveBeenCalledWith('identify_ip', 'unknown');
  });
  it('doesn’t wait long for the same photo from a visitor who left', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const image = photo();
    answer = () => new Promise(() => {});
    send({ image });
    await vi.waitFor(() => expect(readerCalls).toBe(1));
    answer = replies();
    vi.setSystemTime(Date.now() + 31_000);
    expect((await send({ image })).body.status).toBe('sure');
    vi.useRealTimers();
  });
  it.each(['device-limit', 'daily-limit'])('stops at the %s', async (code) => {
    const budget = { reserve: async () => ({ ok: false, code, retryAfter: 3600 }) };
    const result = await send({ image: photo() }, services({ budget }));
    expect(result).toMatchObject({ status: 429, body: { code, retryAfter: 3600, error: expect.any(String) } });
    expect(readerCalls).toBe(0);
  });
  it('keeps the estimated cost of a reading that timed out', async () => {
    const s = services();
    answer = () => Promise.reject(Object.assign(new Error('timed out'), { name: 'TimeoutError' }));
    expect((await send({ image: photo() }, s)).status).toBe(502);
    expect((await s.budget.status()).usd).toBe(0.01);
  });
});

describe('photos', () => {
  const b64 = (...parts) => Buffer.concat(parts.map((p) => Buffer.from(p))).toString('base64');
  const PNG = b64([0x89], 'PNG', [13, 10, 26, 10, 0], 'rest');
  const webp = (size) => b64('RIFF', [size, 255 - size, 1, 0], 'WEBPVP8 ');

  it.each([
    ['image/jpeg', b64([0xff, 0xd8, 0xff, 0xe0], 'rest')],
    ['image/jpeg', b64([0xff, 0xd8, 0xff, 0xdb], 'rest')],
    ['image/png', PNG],
    ['image/webp', webp(0)],
    ['image/webp', webp(200)],
  ])('%s is recognised by its contents', (mediaType, image) => {
    expect(checkImage(image)).toEqual({ image, mediaType });
    expect(checkImage(`data:text/plain;base64,${image}`)).toEqual({ image, mediaType });
  });
  it.each([
    ['nothing', undefined],
    ['a number', 5],
    ['an empty string', ''],
    ['a GIF', b64('GIF89a', 'rest')],
    ['text', b64('hello there')],
    ['not base64', `${PNG}<script>`],
    ['a WAV file', b64('RIFF', [1, 2, 3, 4], 'WAVEfmt ')],
    ['over 4 MB', `/9j/${'A'.repeat(5.6 * 1024 * 1024)}`],
  ])('%s is refused', async (_, image) => {
    expect(await send({ image })).toMatchObject({ status: 422, body: { code: 'bad-image' } });
    expect(readerCalls).toBe(0);
  });
});
