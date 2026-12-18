import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = 'https://example.test/';
});
vi.mock('expo-constants', () => ({ default: {} }));
const { api, ApiError } = await import('../src/api');

const json = (body, status = 200, headers) => Response.json(body, { status, headers });
// Like the real one, it gives up when its signal says so.
const hang = (_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn(async () => json({ ok: true })));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Lets every timer run while waiting for a request. */
async function outcome(promise) {
  const settled = promise.then((value) => ({ value }), (error) => ({ error }));
  await vi.runAllTimersAsync();
  return settled;
}
const requests = () => fetch.mock.calls.map(([url, options]) => ({ url, ...options, body: options.body && JSON.parse(options.body) }));

describe('requests', () => {
  test.each([
    ['search', () => api.search('char & zard', { lang: 'ja', offset: 30 }), 'GET', '/api/search?q=char%20%26%20zard&lang=ja&offset=30'],
    ['card', () => api.card('exu-?'), 'GET', '/api/cards/exu-%3F'],
    ['prices', () => api.prices(['a', 'b']), 'POST', '/api/cards/prices', { ids: ['a', 'b'] }],
    ['history', () => api.history('a-1', 'tp-1-normal'), 'GET', '/api/cards/a-1/history?variant=tp-1-normal'],
    ['identify', () => api.identify('abc', { lang: 'ja', candidates: ['a'] }), 'POST', '/api/identify', { image: 'abc', mediaType: 'image/jpeg', lang: 'ja', candidates: ['a'] }],
    ['savePortfolio', () => api.savePortfolio({ name: 'sam', items: [], share: { id: 'x', key: 'k' } }), 'POST', '/api/portfolios', { name: 'sam', items: [], id: 'x', key: 'k' }],
    ['removePortfolio', () => api.removePortfolio({ id: 'x', key: 'k' }), 'DELETE', '/api/portfolios/x'],
    ['reportPortfolio', () => api.reportPortfolio('x', 'rude'), 'POST', '/api/portfolios/x/report', { reason: 'rude' }],
    ['vaultSync', () => api.vaultSync('tok', { since: 1 }), 'POST', '/api/vault/sync', { since: 1 }],
    ['vaultDelete', () => api.vaultDelete('tok'), 'DELETE', '/api/vault'],
    ['vaultPasskey', () => api.vaultPasskey('login-options', {}), 'POST', '/api/vault/passkey/login-options', {}],
  ])('%s', async (_name, call, method, path, body) => {
    await outcome(call());
    expect(requests()).toEqual([expect.objectContaining({ method, url: `https://example.test${path}`, ...(body && { body }) })]);
    expect(requests()[0].headers['x-device']).toMatch(/^[a-z0-9]{16,40}$/);
  });

  test('carry the keys they need', async () => {
    await outcome(api.vaultSync('tok', {}));
    await outcome(api.vaultPasskey('register', {}, { token: 'tok' }));
    await outcome(api.removePortfolio({ id: 'x', key: 'k' }));
    expect(requests().map(({ headers }) => headers.authorization ?? headers['x-portfolio-key'])).toEqual(['Bearer tok', 'Bearer tok', 'k']);
  });

  test('unwrap what they’re for', async () => {
    fetch.mockImplementation(async () => json({ card: { id: 'a' }, portfolio: { id: 'p' }, results: [1], total: 9 }));
    expect((await outcome(api.card('a'))).value).toEqual({ id: 'a' });
    expect((await outcome(api.portfolio('p'))).value).toEqual({ id: 'p' });
    expect((await outcome(api.search('a'))).value).toMatchObject({ results: [1], total: 9 });
  });
});

describe('problems', () => {
  test('the server’s own words are passed on', async () => {
    fetch.mockImplementation(async () => json({ error: 'You’ve used today’s scans.', code: 'device-limit', retryAfter: 60 }, 429));
    const { error } = await outcome(api.identify('abc'));
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ message: 'You’ve used today’s scans.', status: 429, code: 'device-limit', retryAfter: 60 });
  });

  test('a crash page or the website itself isn’t shown to anyone', async () => {
    fetch.mockImplementation(async () => new Response('<html>502 Bad Gateway', { status: 502 }));
    expect((await outcome(api.identify('abc'))).error).toMatchObject({ message: 'Can’t reach Poke Fire right now.', status: 502 });
    fetch.mockImplementation(async () => new Response('<!doctype html>'));
    expect((await outcome(api.health())).error).toMatchObject({ message: 'Can’t reach Poke Fire right now.', code: 'bad-response' });
  });

  test('being offline is told apart from the server being down', async () => {
    fetch.mockImplementation(async () => Promise.reject(new TypeError('Failed to fetch')));
    expect((await outcome(api.card('a'))).error).toMatchObject({ message: 'Can’t reach Poke Fire right now.', status: 0, code: 'unreachable' });
    vi.stubGlobal('navigator', { onLine: false });
    fetch.mockClear();
    expect((await outcome(api.card('a'))).error).toMatchObject({ message: 'You’re offline.', code: 'offline' });
    expect(fetch).toHaveBeenCalledOnce();
  });

  test('a slow answer is given up on after 15 seconds, or 30 for a scan', async () => {
    fetch.mockImplementation(hang);
    for (const [call, ms] of [[() => api.card('a'), 15_000], [() => api.identify('a'), 30_000]]) {
      let error;
      call().catch((err) => {
        error = err;
      });
      await vi.advanceTimersByTimeAsync(ms - 1);
      expect(error).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect(error).toMatchObject({ code: 'timeout', status: 0 });
    }
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('the caller can cancel, before or during', async () => {
    fetch.mockImplementation(hang);
    const stop = new AbortController();
    const going = outcome(api.search('a', { signal: stop.signal }));
    stop.abort();
    expect((await going).error).toMatchObject({ name: 'AbortError' });
    fetch.mockClear();
    expect((await outcome(api.search('a', { signal: stop.signal }))).error).toMatchObject({ name: 'AbortError' });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('retrying', () => {
  const failOnce = (failure) => fetch.mockImplementationOnce(failure);

  test.each([
    ['a dropped connection', async () => Promise.reject(new TypeError('x'))],
    ['a busy server', async () => json({}, 503)],
  ])('reading gets one more try after %s', async (_name, failure) => {
    failOnce(failure);
    expect((await outcome(api.health())).value).toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('but not two, not for mistakes, and never for something that could happen twice', async () => {
    fetch.mockImplementation(async () => json({}, 503));
    await outcome(api.health());
    expect(fetch).toHaveBeenCalledTimes(2);
    await outcome(api.identify('a'));
    expect(fetch).toHaveBeenCalledTimes(3);
    fetch.mockImplementation(async () => json({ error: 'Card not found.' }, 404));
    await outcome(api.card('a'));
    expect(fetch).toHaveBeenCalledTimes(4);
  });
});
