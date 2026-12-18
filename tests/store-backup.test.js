// Backup and sync, against the real API client and the real server code.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { memoryDb } from '../src/store/memory';
import { fromCode, toCode } from '../src/store/recovery';
import { card, fakeStorage, ready, START, until, variant } from './store-helpers.js';
import { passkeyDevice } from './vault.passkeyDevice.js';

vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = 'https://example.test';
});
vi.mock('expo-constants', () => ({ default: {} }));
const { api } = await import('../src/api');
const { routes } = await import('../server/src/api/vault.js');
const { router } = await import('../server/src/http.js');
const { memoryServices } = await import('../server/src/services/memory.js');

const handle = router(routes);
const HOLO = 'tp-1-holofoil';
let services;
let calls;
let answer; // replaces the server when set

const bodies = () => calls.filter((c) => c.path === '/api/vault/sync').map((c) => c.body);

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  services = memoryServices();
  calls = [];
  answer = null;
  vi.stubGlobal('fetch', async (url, { method, headers, body, keepalive }) => {
    const call = { path: new URL(url).pathname, method, keepalive, body: body && JSON.parse(body) };
    if (call.path === '/api/cards/prices') return new Response('{}', { status: 503 }); // a restored phone looks them up in its own time
    calls.push(call);
    if (answer) return answer(call);
    return handle(new Request(url, { method, headers: { ...headers, origin: 'https://example.test' }, body }), services);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const phone = (options) => ready({ api, db: memoryDb(), storage: fakeStorage(), ...options });
const state = (p) => p.store.backupState().state;
const owned = (p) => p.store.items().map((i) => [i.cardId, i.quantity]).sort();
const copies = (p) => p.store.items().reduce((sum, i) => sum + i.quantity, 0);

/** A phone with a card, backed up. */
async function backedUp(options) {
  const p = await phone(options);
  await p.store.collection.addCard(card(), HOLO);
  await p.store.backup.syncNow();
  return p;
}
const join = async (code) => {
  const p = await phone();
  await p.store.backup.restore(code);
  return p;
};

describe('recovery codes', () => {
  const token = 'abcdefghijkmnpqr-stuvwxyz23456789abcdefghijkmnpqr';

  test('survive being written down', () => {
    const code = toCode(token);
    expect(code).toMatch(/^([A-Z2-9]{4}-){12}[A-Z2-9]{4}$/);
    const read = { vaultId: 'abcdefghijkmnpqr', token };
    for (const typed of [code, code.toLowerCase(), code.replace(/-/g, ' '), `  ${code.replace(/-/g, '')}\n`, code.replaceAll('I', '1'), code.replaceAll('-', '–')]) expect(fromCode(typed)).toEqual(read);
  });

  test('catch every single mistyped character, and swapped neighbours', () => {
    const code = toCode(token);
    for (let i = 0; i < code.length; i++) {
      if (code[i] === '-') continue;
      for (const ch of '2468ACEGKMPRTXZ') if (ch !== code[i]) expect(() => fromCode(code.slice(0, i) + ch + code.slice(i + 1))).toThrow(/isn’t right/);
      const next = code[i + 1];
      if (next && next !== '-' && next !== code[i]) expect(() => fromCode(code.slice(0, i) + next + code[i] + code.slice(i + 2))).toThrow(/isn’t right/);
    }
    for (const bad of ['', null, 'hello', code.slice(0, -1), `${code}2`]) expect(() => fromCode(bad)).toThrow(/isn’t complete/);
  });
});

describe('backing up', () => {
  test('starts by itself after the first card, and not before', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const p = await phone();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toEqual([]);
    expect(p.store.backupState()).toMatchObject({ state: 'starting', code: null, lastSyncAt: null });
    await p.store.collection.addCard(card(), HOLO);
    await p.store.collection.addCard(card('base1-4'), HOLO);
    await vi.advanceTimersByTimeAsync(3500);
    expect(calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(1000);
    vi.useRealTimers();
    await until(() => state(p) === 'ok');
    expect(calls.map((c) => c.path)).toEqual(['/api/vault', '/api/vault/sync']);
    expect(bodies()[0].records.map((r) => r.fields.cardId).sort()).toEqual(['base1-4', 'sv03.5-199']);
    expect(p.store.backupState()).toMatchObject({ lastSyncAt: START, error: null, code: expect.stringMatching(/^[A-Z2-9-]{64}$/) });
  });

  test('sends only what changed, and never bookkeeping or photos', async () => {
    const p = await phone({ storage: fakeStorage({ 'pokey-fire-demo-v1': JSON.stringify({ name: 'sam', cards: [{ id: '17', name: 'Mine', photo: 'data:image/jpeg;base64,AAAA' }] }) }) });
    await p.store.collection.addCard(card(), HOLO);
    await p.store.backup.syncNow();
    await p.store.setSetting('theme', 'dark');
    await p.store.collection.addCard(card('base1-4'), HOLO);
    await p.store.backup.syncNow();
    await p.store.backup.syncNow();
    expect(bodies().map((b) => b.records.length)).toEqual([2, 1, 0]);
    expect(Object.keys(bodies()[0].records[0]).sort()).toEqual(['counts', 'fields', 'id', 'priceAt', 'updatedAt']);
    expect(JSON.stringify(bodies())).not.toContain('data:image');
    expect(Object.keys(bodies()[0].meta).sort()).toEqual(['name', 'share']);
    expect(bodies().slice(1).map((b) => b.meta)).toEqual([{}, {}]);
    expect(p.store.items().find((i) => i.name === 'Mine').image).toMatch(/^data:/);
  });

  const update = (p, price, asOf) => p.store.collection.applyPrices({ 'sv03.5-199': { variants: [variant(HOLO, price, { asOf })] } });

  test('doesn’t send prices, which every phone looks up, until something else changes', async () => {
    const p = await backedUp();
    const two = await join(p.store.backupState().code);
    calls.length = 0;
    for (const price of [100, 110, 120]) {
      p.clock.now += 86_400_000;
      await update(p, price, new Date(p.clock.now).toISOString());
      await p.store.backup.syncNow();
    }
    expect(bodies().map((b) => b.records.length)).toEqual([0, 0, 0]);
    // Nor are they sent because another phone has changed something.
    await two.store.collection.updateItem(two.store.items()[0].id, { note: 'two' });
    await two.store.backup.syncNow();
    calls.length = 0;
    await p.store.backup.syncNow();
    await p.store.backup.syncNow();
    expect(bodies().map((b) => b.records.length)).toEqual([0, 0]);
    expect(p.store.items()).toMatchObject([{ price: 120, note: 'two' }]);
    await p.store.collection.updateItem(p.store.items()[0].id, { note: 'one' });
    await p.store.backup.syncNow();
    expect(bodies().at(-1).records).toMatchObject([{ fields: { note: 'one', marketPrice: 120 } }]);
  });

  test('sends a price update that also says which printing it is', async () => {
    const p = await phone();
    await p.store.collection.addCard({ ...card(), prices: undefined });
    await p.store.backup.syncNow();
    calls.length = 0;
    p.clock.now += 60_000;
    await update(p, 100);
    await p.store.backup.syncNow();
    expect(bodies()[0].records).toMatchObject([{ fields: { variant: HOLO } }]);
  });

  test('a card changed and not sent yet isn’t forgotten when its price changes', async () => {
    const p = await backedUp();
    await p.store.collection.updateItem(p.store.items()[0].id, { note: 'mine' });
    p.clock.now += 60_000;
    await update(p, 120);
    calls.length = 0;
    await p.store.backup.syncNow();
    expect(bodies()[0].records).toMatchObject([{ fields: { note: 'mine' } }]);
  });

  test('leaving before there is a backup doesn’t make one that nobody has the code of', async () => {
    const p = await phone();
    await p.store.collection.addCard(card(), HOLO);
    p.events.onHide();
    await new Promise((done) => setTimeout(done, 20));
    expect(calls).toEqual([]);
  });

  test('sends a big collection in pieces, and another phone gets all of it', async () => {
    const p = await phone();
    await Promise.all(Array.from({ length: 620 }, (_, i) => p.store.collection.addCard(card(`s-${i}`), HOLO)));
    await p.store.backup.syncNow();
    expect(bodies().map((b) => b.records.length)).toEqual([200, 200, 200, 20]);
    expect(copies(await join(p.store.backupState().code))).toBe(620);
  });

  test('sends at once when the app is put away, so nothing waits', async () => {
    const p = await backedUp();
    await p.store.collection.addCard(card('base1-4'), HOLO);
    calls.length = 0;
    p.events.onHide();
    await until(() => calls.length === 1 && state(p) === 'ok');
    expect(calls[0].keepalive).toBe(true);
    p.events.onHide(); // nothing new
    expect(calls).toHaveLength(1);
  });

  test('a card edited while it was being sent is sent again', async () => {
    const p = await backedUp();
    const [{ id }] = p.store.items();
    await p.store.collection.updateItem(id, { note: 'one' });
    const real = services.vault;
    services.vault = (vaultId) => {
      services.vault = real;
      const v = real(vaultId);
      return { check: (token) => v.check(token), sync: async (body) => {
        await p.store.collection.updateItem(id, { note: 'two' });
        return v.sync(body);
      } };
    };
    await p.store.backup.syncNow();
    const other = await join(p.store.backupState().code);
    expect(other.store.items()[0].note).toBe('two');
  });

  test('a card the server won’t take doesn’t hold up the rest', async () => {
    const p = await phone();
    await p.store.collection.addCard(card('huge', undefined, { name: 'x'.repeat(5000) }), HOLO);
    await p.store.collection.addCard(card(), HOLO);
    await p.store.backup.syncNow();
    expect(p.store.backupState()).toMatchObject({ state: 'ok', error: '1 card couldn’t be backed up.' });
    expect(owned(await join(p.store.backupState().code))).toEqual([['sv03.5-199', 1]]);
  });
});

describe('when the server is out of reach', () => {
  const problem = (status, body = {}) => () => Response.json(body, { status });

  test.each([[404], [503], [500]])('a %i is quiet, and retried less and less often', async (status) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    answer = problem(status);
    const p = await phone();
    await p.store.collection.addCard(card(), HOLO);
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toHaveLength(1);
    expect(state(p)).toBe('error');
    expect(p.store.status().error).toBeNull();
    expect(copies(p)).toBe(1);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(calls).toHaveLength(2);
    // More cards don't make it try sooner.
    await p.store.collection.addCard(card(), HOLO);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(calls).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(24 * 3_600_000);
    expect(calls.length).toBeLessThan(70);
    answer = null;
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    vi.useRealTimers();
    await until(() => state(p) === 'ok');
    expect(copies(await join(p.store.backupState().code))).toBe(2);
  });

  test('being told to wait is respected', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    answer = problem(429, { error: 'Slow down.', code: 'too-fast', retryAfter: 120 });
    const p = await phone();
    await p.store.collection.addCard(card(), HOLO);
    await vi.advanceTimersByTimeAsync(100_000);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(calls).toHaveLength(2);
    expect(state(p)).toBe('error');
  });

  test('offline waits for the connection', async () => {
    const p = await phone({ online: { is: false } });
    await p.store.collection.addCard(card(), HOLO);
    await p.store.backup.syncNow();
    expect(state(p)).toBe('offline');
    expect(calls).toEqual([]);
    p.online.is = true;
    p.events.onOnline();
    await until(() => state(p) === 'ok');
  });

  test('an answer lost on the way back changes nothing', async () => {
    const p = await backedUp();
    await p.store.collection.addCard(card(), HOLO);
    const real = fetch;
    vi.stubGlobal('fetch', async (...args) => {
      await real(...args); // the server did its part
      throw new TypeError('network');
    });
    await expect(p.store.backup.syncNow()).rejects.toMatchObject({ status: 0 });
    vi.stubGlobal('fetch', real);
    await p.store.backup.syncNow();
    expect(copies(p)).toBe(2);
    expect(copies(await join(p.store.backupState().code))).toBe(2);
  });

  test('dying between the answer and saving it loses nothing', async () => {
    const one = await backedUp();
    const two = await join(one.store.backupState().code);
    await two.store.collection.addCard(card('base1-4'), HOLO);
    await two.store.backup.syncNow();
    const real = one.db.transact;
    one.db.transact = async () => Promise.reject(new Error('killed'));
    await one.store.backup.syncNow().catch(() => {});
    one.db.transact = real;
    const reopened = await phone({ db: one.db });
    await until(() => copies(reopened) === 2);
  });
});

describe('two devices', () => {
  test('a new phone gets everything, and from then on both stay the same', async () => {
    const one = await backedUp();
    await one.store.setSetting('name', 'sam');
    await one.store.setSetting('share', { id: 'abc', key: 'secret' });
    await one.store.setSetting('theme', 'dark');
    await one.store.alerts.add({ cardId: 'base1-4', variant: HOLO, name: 'Charizard', direction: 'above', target: 500 });
    await one.store.backup.syncNow();

    const two = await phone();
    await two.store.collection.addCard(card('base1-58'), HOLO);
    expect(await two.store.backup.restore(one.store.backupState().code)).toEqual({ cards: 2 });
    expect(owned(two)).toEqual([['base1-58', 1], ['sv03.5-199', 1]]);
    expect(two.store.getSetting('name')).toBe('sam');
    expect(two.store.getSetting('share')).toEqual({ id: 'abc', key: 'secret' });
    expect(two.store.getSetting('theme')).toBe('system'); // belongs to each phone
    expect(two.store.alertList()).toMatchObject([{ cardId: 'base1-4', target: 500 }]);
    expect(two.store.backupState().code).toBe(one.store.backupState().code);

    await two.store.backup.syncNow();
    one.clock.now += 120_000;
    one.events.onShow();
    await until(() => copies(one) === 2);
    expect(owned(one)).toEqual(owned(two));
  });

  test('scanning a card doesn’t wipe what the owner wrote about it on the other', async () => {
    const one = await backedUp();
    const two = await join(one.store.backupState().code);
    const { itemId } = await one.store.collection.addCard(card('base1-4'), HOLO);
    const own = { grade: { company: 'PSA', value: '10' }, gradedPrice: 900, manualPrice: 80, paid: 12, note: 'signed' };
    await one.store.collection.updateItem(itemId, own);
    two.clock.now += 60_000;
    const again = await two.store.collection.addCard(card('base1-4'), HOLO);
    await again.undo();
    await two.store.collection.addCard(card('base1-4'), HOLO);
    for (const p of [one, two, one]) await p.store.backup.syncNow();
    for (const p of [one, two]) {
      const copies = p.store.items().filter((i) => i.cardId === 'base1-4');
      expect(copies).toHaveLength(2);
      expect(copies.find((i) => i.grade)).toMatchObject({ ...own, quantity: 1 });
      expect(copies.find((i) => !i.grade)).toMatchObject({ quantity: 1, price: 100, manualPrice: null, paid: null, note: '' });
    }
  });

  test.each([
    ['answered which printing it is', (p, id) => p.store.collection.updateItem(id, { needsCheck: false })],
    ['wrote a note', (p, id) => p.store.collection.updateItem(id, { note: 'new' })],
    ['removed it again', (p, id) => p.store.collection.removeItem(id)],
  ])('a card scanned, and %s, before restoring keeps what the backup says', async (what, change) => {
    const one = await backedUp();
    const [{ id }] = one.store.items();
    const own = { gradedPrice: 5000, paid: 300 };
    await one.store.collection.updateItem(id, { ...own, grade: { company: 'PSA', value: '10' } });
    await one.store.backup.syncNow();
    const two = await phone();
    two.clock.now += 60_000;
    await change(two, (await two.store.collection.addCard(card(), HOLO, { needsCheck: true })).itemId);
    await two.store.backup.restore(one.store.backupState().code);
    for (const p of [two, one, two]) await p.store.backup.syncNow();
    for (const p of [one, two]) {
      expect(p.store.items().find((i) => i.grade)).toMatchObject({ ...own, quantity: 1, price: 5000 });
      expect(copies(p)).toBe(what === 'removed it again' ? 1 : 2);
    }
  });

  test('changing different things about one card keeps both', async () => {
    const one = await backedUp();
    const two = await join(one.store.backupState().code);
    const [{ id }] = one.store.items();
    await one.store.collection.updateItem(id, { paid: 12 });
    two.clock.now += 60_000;
    await two.store.collection.updateItem(id, { note: 'signed' });
    for (const p of [one, two, one]) await p.store.backup.syncNow();
    for (const p of [one, two]) expect(p.store.items()).toMatchObject([{ paid: 12, note: 'signed', quantity: 1 }]);
  });

  test('marking a synced stack as worn marks every copy in it', async () => {
    const one = await backedUp();
    const two = await join(one.store.backupState().code);
    const [{ id }] = one.store.items();
    await two.store.collection.addCard(card(), HOLO);
    for (const p of [two, one]) await p.store.backup.syncNow();
    await one.store.collection.updateItem(id, { condition: 'DMG' });
    for (const p of [one, two, one]) await p.store.backup.syncNow();
    for (const p of [one, two]) expect(p.store.items()).toMatchObject([{ condition: 'DMG', quantity: 2 }]);
  });

  const GRADED = { grade: { company: 'PSA', value: '10' }, gradedPrice: 5000 };
  test.each([
    ['graded it, and that', GRADED, 'one', 5000],
    ['graded it, but this', GRADED, 'two', 5000],
    ['marked it as worn, and that', { condition: 'DMG' }, 'one', null],
    ['marked it as worn, but this', { condition: 'DMG' }, 'two', null],
  ])('in sync, one %s is sent first: a copy scanned on the other meanwhile is not', async (_what, change, first, price) => {
    const one = await backedUp();
    const two = await join(one.store.backupState().code);
    await one.store.collection.updateItem(one.store.items()[0].id, { ...change, note: 'mine' });
    two.clock.now += 60_000;
    await two.store.collection.addCard(card(), HOLO);
    const order = first === 'one' ? [one, two] : [two, one];
    for (const p of [...order, ...order, ...order]) await p.store.backup.syncNow();
    for (const p of [one, two]) {
      const all = p.store.items();
      expect(all).toHaveLength(2);
      const changed = all.find((i) => i.grade || i.condition === 'DMG');
      expect(changed).toMatchObject({ ...change, note: 'mine', quantity: 1 });
      if (price) expect(changed.price).toBe(price);
      expect(all.find((i) => i !== changed)).toMatchObject({ condition: 'NM', grade: null, quantity: 1, price: 100, note: '' });
    }
    const [a, b] = [one, two].map((p) => p.store.items().map((i) => i.id).sort());
    expect(a).toEqual(b);
    await one.store.backup.syncNow();
    expect(bodies().at(-1).records).toEqual([]);
  });

  test('in sync, grading it on both is still one card', async () => {
    const one = await backedUp();
    const two = await join(one.store.backupState().code);
    for (const p of [one, two]) await p.store.collection.updateItem(p.store.items()[0].id, GRADED);
    for (const p of [one, two, one, two]) await p.store.backup.syncNow();
    for (const p of [one, two]) expect(p.store.items()).toMatchObject([{ ...GRADED, quantity: 1 }]);
  });

  test('in sync, one graded and removed its copy: the one scanned on the other is the ordinary card', async () => {
    const one = await backedUp();
    const two = await join(one.store.backupState().code);
    const [{ id }] = one.store.items();
    await one.store.collection.updateItem(id, GRADED);
    await one.store.collection.removeItem(id);
    await two.store.collection.addCard(card(), HOLO);
    for (const p of [one, two, one]) await p.store.backup.syncNow();
    for (const p of [one, two]) expect(p.store.items()).toMatchObject([{ grade: null, quantity: 1, price: 100 }]);
  });

  test('restoring removed cards on both counts once', async () => {
    const one = await backedUp();
    await one.store.collection.setQuantity(one.store.items()[0].id, 3);
    const [{ id }] = one.store.items();
    await one.store.collection.removeItem(id);
    await one.store.backup.syncNow();
    const two = await join(one.store.backupState().code);
    for (const p of [one, two]) await p.store.collection.restoreRemoved(id);
    for (const p of [one, two, one]) await p.store.backup.syncNow();
    expect([copies(one), copies(two)]).toEqual([3, 3]);
  });

  test('the same card added on both while apart counts twice, in one stack', async () => {
    const one = await backedUp();
    const two = await join(one.store.backupState().code);
    await one.store.collection.addCard(card(), HOLO);
    await two.store.collection.addCard(card(), HOLO);
    for (const p of [one, two, one]) await p.store.backup.syncNow();
    expect([owned(one), owned(two)]).toEqual([[['sv03.5-199', 3]], [['sv03.5-199', 3]]]);
  });

  test('a new card scanned on both while apart is one stack of two', async () => {
    const one = await backedUp();
    const two = await join(one.store.backupState().code);
    for (const p of [one, two]) await p.store.collection.addCard(card('base1-4'), HOLO);
    for (const p of [one, two, one]) await p.store.backup.syncNow();
    expect(owned(one)).toEqual([['base1-4', 2], ['sv03.5-199', 1]]);
    expect(owned(two)).toEqual(owned(one));
  });

  test('deleting on one while adding on the other keeps the added copy', async () => {
    const one = await backedUp();
    const two = await join(one.store.backupState().code);
    await one.store.collection.clearAll();
    await two.store.collection.addCard(card(), HOLO);
    for (const p of [one, two, one]) await p.store.backup.syncNow();
    expect(owned(one)).toEqual([['sv03.5-199', 1]]);
    expect(owned(two)).toEqual(owned(one));
  });

  test('correcting a scan on one doesn’t change a copy added on the other', async () => {
    const one = await backedUp();
    const two = await join(one.store.backupState().code);
    await one.store.collection.replaceCard(one.store.items()[0].id, card('base1-4'), HOLO);
    await two.store.collection.addCard(card(), HOLO);
    for (const p of [one, two, one]) await p.store.backup.syncNow();
    expect(owned(one)).toEqual([['base1-4', 1], ['sv03.5-199', 1]]);
    expect(owned(two)).toEqual(owned(one));
  });
});

describe('restoring', () => {
  test('a mistyped or unknown code changes nothing', async () => {
    const p = await backedUp();
    const before = p.store.backupState();
    await expect(p.store.backup.restore(before.code.replace(/^./, (ch) => (ch === 'A' ? 'B' : 'A')))).rejects.toThrow(/mistyped/);
    await expect(p.store.backup.restore(toCode('a'.repeat(16) + '-' + 'b'.repeat(32)))).rejects.toThrow('This backup no longer exists.');
    expect(p.store.backupState()).toEqual(before);
    expect(copies(p)).toBe(1);
  });

  test('with a passkey', async () => {
    const device = await passkeyDevice({ origin: 'https://example.test' });
    const passkey = { supported: () => true, register: device.register, login: (options) => device.login({ ...options, rpId: 'example.test' }) };
    const one = await backedUp({ passkey });
    expect(one.store.backupState()).toMatchObject({ passkey: false, passkeySupported: true });
    await one.store.backup.savePasskey();
    expect(one.store.backupState().passkey).toBe(true);
    const two = await phone({ passkey });
    expect(await two.store.backup.restoreWithPasskey()).toEqual({ cards: 1 });
    expect(two.store.backupState().passkey).toBe(true);
  });

  test('keeps hold of both shared links, so that either can be turned off', async () => {
    const one = await backedUp();
    await one.store.setSetting('share', { id: 'vault', key: 'k1' });
    await one.store.backup.syncNow();
    const two = await phone();
    two.clock.now += 1000;
    await two.store.setSetting('share', { id: 'phone', key: 'k2' });
    await two.store.backup.restore(one.store.backupState().code);
    const links = [two.store.getSetting('share'), ...two.store.getSetting('oldShares')];
    expect(new Set(links.map((l) => l.id))).toEqual(new Set(['vault', 'phone']));
    expect((await join(one.store.backupState().code)).store.getSetting('oldShares')).toEqual([]);
  });

  test('works even where nothing can be stored', async () => {
    const one = await backedUp();
    const two = await phone({ open: async () => Promise.reject(new Error('private mode')) });
    await two.store.collection.addCard(card('base1-4'), HOLO);
    expect(state(two)).toBe('starting');
    expect(await two.store.backup.restore(one.store.backupState().code)).toEqual({ cards: 2 });
  });
});

describe('turning it off', () => {
  test('stops it, and on again carries on with the same backup', async () => {
    const p = await backedUp();
    const { code } = p.store.backupState();
    await p.store.backup.turnOff();
    calls.length = 0;
    await p.store.collection.addCard(card('base1-4'), HOLO);
    await p.store.backup.syncNow();
    expect(calls).toEqual([]);
    expect(p.store.backupState()).toMatchObject({ state: 'off', code });
    await p.store.backup.turnOn();
    expect(p.store.backupState()).toMatchObject({ state: 'ok', code });
    expect(copies(await join(code))).toBe(2);
  });

  test('deleting the backup keeps the cards here; another phone is told, and can start afresh', async () => {
    const one = await backedUp();
    const { code } = one.store.backupState();
    const two = await join(code);
    await one.store.backup.deleteCloud();
    expect(one.store.backupState()).toMatchObject({ state: 'off', code: null });
    expect(copies(one)).toBe(1);
    await expect(two.store.backup.syncNow()).rejects.toThrow('This backup no longer exists.');
    expect(two.store.backupState()).toMatchObject({ state: 'error', error: 'This backup no longer exists.' });
    await two.store.backup.turnOn();
    expect(two.store.backupState().state).toBe('ok');
    expect(two.store.backupState().code).not.toBe(code);
    expect(copies(await join(two.store.backupState().code))).toBe(1);
  });

  test('two tabs making a backup at once end up with one', async () => {
    const db = memoryDb();
    const { store } = await ready({ db });
    await store.collection.addCard(card(), HOLO);
    const tabs = await Promise.all([phone({ db }), phone({ db })]);
    await until(() => calls.some((c) => c.method === 'DELETE') || calls.filter((c) => c.path === '/api/vault').length === 1);
    await Promise.all(tabs.map((t) => until(() => state(t) === 'ok')));
    const { store: later } = await phone({ db });
    expect(copies(await join(later.backupState().code))).toBe(1);
  });
});
