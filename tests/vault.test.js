import { beforeEach, describe, expect, test, vi } from 'vitest';
import { routes } from '../server/src/api/vault.js';
import { router } from '../server/src/http.js';
import { memoryServices } from '../server/src/services/memory.js';
import { passkeyDevice } from './vault.passkeyDevice.js';

const handle = router(routes);
let services;
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  services = memoryServices();
});

async function call(method, path, { token, body, origin = 'https://example.test' } = {}) {
  const headers = { origin, ...(token && { authorization: `Bearer ${token}` }) };
  const res = await handle(new Request(`https://example.test${path}`, { method, headers, body: body && JSON.stringify(body) }), services);
  return { status: res.status, ...(await res.json()) };
}
const create = () => call('POST', '/api/vault');
const sync = (token, body = {}) => call('POST', '/api/vault/sync', { token, body });
const destroy = (token) => call('DELETE', '/api/vault', { token });

const PHONE = 'phone00000000000';
const TABLET = '2tablet000000000'; // device ids can start with a digit
const record = (id, over) => ({ id, fields: { name: 'Pikachu', note: '', grade: null }, updatedAt: 1000, priceAt: 1000, counts: { [PHONE]: { n: 1, v: 1 } }, ...over });

describe('a new vault', () => {
  test('gets an unguessable token that opens only it', async () => {
    const [a, b] = [await create(), await create()];
    expect(a.status).toBe(200);
    expect(a.vaultId).toMatch(/^[a-z0-9]{16}$/);
    expect(a.token).toMatch(new RegExp(`^${a.vaultId}-[a-z0-9]{32}$`));
    expect(await sync(a.token)).toEqual({ status: 200, seq: 0, more: false, records: [], meta: {}, rejected: [] });
    expect((await sync(`${a.vaultId}-${b.token.split('-')[1]}`)).status).toBe(401);
  });

  test('its token is not stored as it is', async () => {
    const { vaultId, token } = await create();
    const stored = services.vault(vaultId).storage.sql('SELECT * FROM tokens');
    expect(stored).toHaveLength(1);
    expect(JSON.stringify(stored)).not.toContain(token.split('-')[1]);
  });

  test('is rate limited by visitor', async () => {
    services.limit = async (name) => name !== 'vault';
    expect(await create()).toMatchObject({ status: 429, code: 'too-fast' });
  });
});

describe('getting in', () => {
  test.each([undefined, '', 'nonsense', 'x'.repeat(500)])('token %j', async (token) => {
    expect(await sync(token)).toMatchObject({ status: 401, code: 'wrong-token' });
  });

  test('a vault that never existed is a 404, and asking doesn’t create it', async () => {
    const token = `${'a'.repeat(16)}-${'b'.repeat(32)}`;
    expect(await sync(token)).toMatchObject({ status: 404, code: 'unknown-vault' });
    expect(await sync(token)).toMatchObject({ status: 404 });
    expect(services.vault('a'.repeat(16)).storage.sql('SELECT * FROM sqlite_master')).toEqual([]);
  });
});

describe('syncing', () => {
  let token;
  beforeEach(async () => ({ token } = await create()));

  test('what one device saves, another gets', async () => {
    const pushed = await sync(token, { records: [record('a'), record('b')], meta: { name: { value: 'Ash', updatedAt: 5 } } });
    expect(pushed).toMatchObject({ seq: 3, records: [], rejected: [] });
    const fresh = await sync(token, { since: 0 });
    expect(fresh).toMatchObject({ seq: 3, more: false, records: [record('a'), record('b')], meta: { name: { value: 'Ash', updatedAt: 5 } } });
    expect(await sync(token, { since: 3 })).toMatchObject({ seq: 3, records: [], meta: {} });
  });

  test('edits on two devices merge: the later fields, and everyone’s copies', async () => {
    await sync(token, { records: [record('a')] });
    const answer = await sync(token, {
      since: 0,
      records: [record('a', { updatedAt: 2000, fields: { name: 'Pikachu', note: 'mint' }, counts: { [TABLET]: { n: 2, v: 2 } } })],
    });
    expect(answer.records).toHaveLength(1);
    expect(answer.records[0]).toMatchObject({ fields: { note: 'mint' }, counts: { [PHONE]: { n: 1, v: 1 }, [TABLET]: { n: 2, v: 2 } } });
    const stale = await sync(token, { since: answer.seq, records: [record('a', { updatedAt: 1500, fields: { name: 'old' } })] });
    expect(stale.seq).toBe(answer.seq);
  });

  test('the later setting wins', async () => {
    await sync(token, { meta: { name: { value: 'new', updatedAt: 9 } } });
    const { meta } = await sync(token, { meta: { name: { value: 'old', updatedAt: 8 } } });
    expect(meta.name.value).toBe('new');
  });

  test('sending the same thing again changes nothing', async () => {
    const body = { records: [record('a')], meta: { name: { value: 'Ash', updatedAt: 5 } } };
    const { seq } = await sync(token, body);
    expect(await sync(token, { ...body, since: seq })).toMatchObject({ seq, records: [], meta: {} });
  });

  test('a big collection comes in pages, each starting where the last stopped', async () => {
    for (let from = 0; from < 1200; from += 200) await sync(token, { records: Array.from({ length: 200 }, (_, n) => record(`card-${from + n}`)) });
    const ids = new Set();
    let since = 0;
    let pages = 0;
    for (let more = true; more; pages++) {
      const page = await sync(token, { since });
      page.records.forEach((r) => ids.add(r.id));
      ({ seq: since, more } = page);
    }
    expect([pages, ids.size, since]).toEqual([3, 1200, 1200]);
  });

  test('keeps only the parts of a record it knows', async () => {
    await sync(token, { records: [record('a', { extra: 'x', counts: { [PHONE]: { n: 1, v: 1, junk: true } } })] });
    expect((await sync(token)).records).toEqual([record('a')]);
  });

  test.each([
    ['null', null],
    ['no id', record('')],
    ['a number for an id', record(5)],
    ['a long id', record('x'.repeat(201))],
    ['no fields', record('a', { fields: undefined })],
    ['fields in a list', record('a', { fields: [] })],
    ['deep fields', record('a', { fields: { a: { b: { c: { d: 1 } } } } })],
    ['a dangerous key', JSON.parse('{"id":"a","updatedAt":1,"counts":{},"fields":{"__proto__":1}}')],
    ['no time', record('a', { updatedAt: undefined })],
    ['a bad edit time', record('a', { edited: { note: 'now' } })],
    ['a broken count', record('a', { counts: { [PHONE]: { n: 1.5, v: 1 } } })],
    ['too many devices', record('a', { counts: Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`device${i}`, { n: 1, v: 1 }])) })],
    ['more than 4 KB', record('a', { fields: { note: 'é'.repeat(2100) } })],
  ])('leaves out a record with %s, and saves the rest', async (_what, bad) => {
    const answer = await sync(token, { records: [bad, record('good')] });
    expect(answer).toMatchObject({ status: 200, seq: 1 });
    expect(answer.rejected).toHaveLength(1);
    expect((await sync(token)).records.map((r) => r.id)).toEqual(['good']);
  });

  test.each([{ records: 'all' }, { records: {} }, { meta: 3 }, { meta: null }, { meta: [] }])('refuses %j', async (body) => {
    expect((await sync(token, body)).status).toBe(400);
  });

  test.each([-1, 1.5, '3', null, 1e300])('reads an odd `since` of %j as the beginning', async (since) => {
    await sync(token, { records: [record('a')] });
    expect((await sync(token, { since })).records).toHaveLength(1);
  });

  test('refuses more than 2 MB at once', async () => {
    expect(await sync(token, { records: [{ note: 'x'.repeat(2.1 * 1024 * 1024) }] })).toMatchObject({ status: 413, code: 'too-large' });
  });

  test('holds 20,000 records and no more, saving nothing of what doesn’t fit', async () => {
    const batch = (from, n) => Array.from({ length: n }, (_, i) => record(`c${from + i}`, { fields: {} }));
    for (let from = 0; from < 20_000; from += 250) expect((await sync(token, { records: batch(from, 250) })).status).toBe(200);
    expect(await sync(token, { records: batch(19_999, 2) })).toMatchObject({ status: 413, code: 'full' });
    expect((await sync(token, { since: 20_000 })).seq).toBe(20_000);
    expect((await sync(token, { since: 20_000, records: [record('c1', { updatedAt: 5000 })] })).seq).toBe(20_001);
  });

  test('refuses more than 250 records or 20 settings at once', async () => {
    const records = Array.from({ length: 251 }, (_, i) => record(`c${i}`));
    const meta = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`k${i}`, { value: 1, updatedAt: 1 }]));
    expect(await sync(token, { records })).toMatchObject({ status: 413, code: 'too-large' });
    expect(await sync(token, { meta })).toMatchObject({ status: 413, code: 'too-large' });
    expect((await sync(token)).seq).toBe(0);
  });

  test('is rate limited, by backup and by visitor', async () => {
    const asked = [];
    services.limit = async (name, key) => asked.push(key) < 2;
    expect((await sync(token)).status).toBe(429);
    expect(asked).toEqual([token.split('-')[0], 'unknown']);
  });

  test('stops saving at the visitor’s daily quota, which only people with a token can use up', async () => {
    services.budget.take = vi.fn(async () => false);
    expect((await sync(`${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`, { records: [record('a')] })).status).toBe(401);
    expect(services.budget.take).not.toHaveBeenCalled();
    expect(await sync(token, { records: [record('a')] })).toMatchObject({ status: 429, code: 'daily-limit' });
    expect(services.budget.take).toHaveBeenCalledWith('records', 'unknown', 1, token.split('-')[0]);
    expect(await sync(token)).toMatchObject({ status: 200, seq: 0 });
    expect((await create()).status).toBe(429);
  });
});

describe('deleting', () => {
  test('removes everything; the token stops working', async () => {
    const { token, vaultId } = await create();
    await sync(token, { records: [record('a')] });
    expect((await destroy(`${vaultId}-${'b'.repeat(32)}`)).status).toBe(401);
    expect(await destroy(token)).toEqual({ status: 200, removed: true });
    expect((await sync(token)).status).toBe(404);
    expect((await destroy(token)).status).toBe(404);
  });

  test('is rate limited by visitor', async () => {
    const { token } = await create();
    services.limit = async (name) => name !== 'vault';
    expect((await destroy(token)).status).toBe(429);
    services.limit = async () => true;
    expect((await sync(token)).status).toBe(200);
  });
});

describe('passkeys', () => {
  const step = (name, options) => call('POST', `/api/vault/passkey/${name}`, options);
  let token;
  let device;
  beforeEach(async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    ({ token } = await create());
    device = await passkeyDevice({ origin: 'https://example.test' });
  });
  async function register() {
    const { options } = await step('register-options', { token, body: {} });
    return step('register', { token, body: { response: await device.register(options) } });
  }
  async function login(change = (r) => r) {
    const { options } = await step('login-options', { body: {} });
    return step('login', { body: { response: change(await device.login(options)) } });
  }

  test('register on one device, get in on another with a token of its own', async () => {
    await sync(token, { records: [record('a')] });
    expect(await register()).toEqual({ status: 200, saved: true });
    const back = await login();
    expect(back).toMatchObject({ status: 200, vaultId: token.split('-')[0] });
    expect(back.token).not.toBe(token);
    expect((await sync(back.token)).records).toHaveLength(1);
    expect((await sync(token)).status).toBe(200);
  });

  test('options ask for a passkey on this site', async () => {
    const { options } = await step('register-options', { token, body: {} });
    expect(options).toMatchObject({ rp: { id: 'example.test' }, authenticatorSelection: { residentKey: 'required', userVerification: 'required' } });
    expect((await step('login-options', { body: {} })).options.rpId).toBe('example.test');
  });

  test('registering needs the vault’s token', async () => {
    expect((await step('register-options', { body: {} })).status).toBe(401);
    expect((await step('register-options', { token: `${token.slice(0, -1)}!`, body: {} })).status).toBe(401);
  });

  test('an answer works once', async () => {
    await register();
    const { options } = await step('login-options', { body: {} });
    const response = await device.login(options);
    expect((await step('login', { body: { response } })).status).toBe(200);
    expect(await step('login', { body: { response } })).toMatchObject({ status: 401, code: 'passkey-failed' });
  });

  test('an answer is too late after five minutes', async () => {
    await register();
    vi.useFakeTimers({ toFake: ['Date'] });
    const { options } = await step('login-options', { body: {} });
    vi.setSystemTime(Date.now() + 301_000);
    expect((await step('login', { body: { response: await device.login(options) } })).status).toBe(401);
    vi.useRealTimers();
  });

  test('a challenge for one thing can’t be used for another', async () => {
    await register();
    const { options } = await step('register-options', { token, body: {} });
    expect((await step('login', { body: { response: await device.login({ ...options, rpId: 'example.test' }) } })).status).toBe(401);
    const other = await create();
    expect((await step('register', { token: other.token, body: { response: await device.register(options) } })).status).toBe(401);
  });

  test('a forged signature is refused', async () => {
    await register();
    const forged = await passkeyDevice({ origin: 'https://example.test', id: device.id });
    device = forged;
    expect(await login()).toMatchObject({ status: 401, code: 'passkey-failed', error: 'That passkey didn’t work. Please try again.' });
  });

  test.each([undefined, null, 'x', {}, { id: 'x', response: {} }, { id: 'x', response: { clientDataJSON: '!!' } }])('a malformed answer %j is refused', async (response) => {
    expect((await step('login', { body: { response } })).status).toBe(401);
  });

  test('other sites are refused', async () => {
    expect(await step('login-options', { body: {}, origin: 'https://evil.test' })).toMatchObject({ status: 403, code: 'wrong-site' });
  });

  test('an unregistered passkey, and one whose vault was deleted, find nothing', async () => {
    expect(await login()).toMatchObject({ status: 404 });
    await register();
    await destroy(token);
    expect(await login()).toMatchObject({ status: 404, code: 'unknown-vault' });
  });

  test('someone else’s passkey can’t be claimed', async () => {
    await register();
    const other = await create();
    const copy = await passkeyDevice({ origin: 'https://example.test', id: device.id });
    const { options } = await step('register-options', { token: other.token, body: {} });
    expect((await step('register', { token: other.token, body: { response: await copy.register(options) } })).status).toBe(401);
    await destroy(other.token);
    expect((await login()).vaultId).toBe(token.split('-')[0]);
  });

  test('a backup holds ten, and asking for more is rate limited', async () => {
    for (let n = 0; n < 10; n++) {
      device = await passkeyDevice({ origin: 'https://example.test' });
      expect((await register()).status).toBe(200);
    }
    device = await passkeyDevice({ origin: 'https://example.test' });
    expect(await register()).toMatchObject({ status: 400, code: 'too-many-passkeys' });
    services.limit = async (name) => name !== 'vault';
    for (const name of ['register-options', 'register', 'login-options', 'login']) expect((await step(name, { token, body: {} })).status).toBe(429);
  });

  test('on localhost the page can be on another port', async () => {
    const ask = (origin) =>
      handle(new Request('http://localhost:8797/api/vault/passkey/login-options', { method: 'POST', headers: { origin }, body: '{}' }), services);
    expect((await ask('http://localhost:8081')).status).toBe(200);
    expect((await ask('https://example.test')).status).toBe(403);
  });

  test('many logins never push out the recovery code', async () => {
    await register();
    const logins = [];
    for (let n = 0; n < 55; n++) logins.push((await login()).token);
    expect((await sync(token)).status).toBe(200);
    expect((await sync(logins[0])).status).toBe(401);
    expect((await sync(logins.at(-1))).status).toBe(200);
  });
});
