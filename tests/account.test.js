// Accounts: the server's side of signing in, and the app's, against each other.
import { generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { codeDigits, stillWaiting, tidyUsername } from '../src/account/info';
import { memoryDb } from '../src/store/memory';
import { card, fakeStorage, ready, until } from './store-helpers.js';

vi.hoisted(() => {
  process.env.EXPO_PUBLIC_API_URL = 'https://pokefire.app';
});
vi.mock('expo-constants', () => ({ default: {} }));
const { api } = await import('../src/api');
const { readArrival } = await import('../src/account/arrival.web.js');
const { cleanEmail } = await import('../server/src/accounts.js');
const { handle } = await import('../server/src/app.js');
const { memoryServices } = await import('../server/src/services/memory.js');
const { sha256 } = await import('../server/src/secrets.js');

const HOLO = 'tp-1-holofoil';
const CLIENT = 'client.apps.googleusercontent.com';
const NONCE = 'n'.repeat(32);
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;

let services;
let sent;
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  sent = [];
  services = memoryServices({ vars: { GOOGLE_CLIENT_ID: CLIENT }, mail: async (message) => void sent.push(message) });
  vi.stubGlobal('fetch', async (url, { method, headers, body } = {}) => {
    if (String(url).includes('googleapis.com')) return Response.json({ keys: [{ kid: 'k1', ...publicKey.export({ format: 'jwk' }) }] });
    if (String(url).endsWith('/api/cards/prices')) return new Response('{}', { status: 503 });
    return handle(new Request(url, { method, headers, body }), services);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
async function googleToken(over = {}, { key = privateKey, head = { alg: 'RS256', kid: 'k1' } } = {}) {
  const claims = { iss: 'https://accounts.google.com', aud: CLIENT, exp: Date.now() / 1000 + 3600, sub: 'g-1', email: 'Ash@gmail.com', email_verified: true, nonce: await sha256(NONCE), ...over };
  const body = `${part(head)}.${part(claims)}`;
  return `${body}.${sign('RSA-SHA256', Buffer.from(body), key).toString('base64url')}`;
}
const google = async (over, options) => api.accountGoogle({ credential: await googleToken(over, options), nonce: NONCE });
const problem = (promise) => promise.then(() => null, (err) => err.code);

const lastCode = () => /code is (\d{3}) (\d{3})/.exec(sent.at(-1).text).slice(1).join('');
const lastLink = () => /#link=([a-z0-9]+)/.exec(sent.at(-1).text)[1];
async function byEmail(email = 'ash@example.com') {
  const { request } = await api.accountEmail(email);
  return api.accountVerify({ request, code: lastCode() });
}

const phone = (options) => ready({ api, db: memoryDb(), storage: fakeStorage(), ...options });
const copies = (p) => p.store.items().reduce((sum, i) => sum + i.quantity, 0);
async function signIn(p, email = 'ash@example.com') {
  const { request } = await api.accountEmail(email);
  return p.store.account.withCode(request, lastCode());
}

describe('an email', () => {
  test('has a code and a link to this site, and either signs in', async () => {
    const first = await byEmail(' Ash@Example.com ');
    expect(sent[0].to).toBe('ash@example.com');
    expect(sent[0].text).toContain('https://pokefire.app/signin#link=');
    expect(first.user).toEqual({ email: 'ash@example.com', username: null, billing: expect.stringMatching(/^pf[0-9a-f]{30}$/) });
    await api.accountEmail('ash@example.com');
    expect(await api.accountLink(lastLink())).toEqual({ email: 'ash@example.com' });
    const second = await api.accountVerify({ link: lastLink() });
    expect(second.vault.vaultId).toBe(first.vault.vaultId);
    expect(second.session).not.toBe(first.session);
  });

  test('works once, by link or by code', async () => {
    const { request } = await api.accountEmail('ash@example.com');
    await api.accountVerify({ link: lastLink() });
    expect(await problem(api.accountVerify({ link: lastLink() }))).toBe('expired');
    expect(await problem(api.accountLink(lastLink()))).toBe('expired');
    expect(await problem(api.accountVerify({ request, code: lastCode() }))).toBe('expired');
  });

  test('allows five guesses, even all at once', async () => {
    const { request } = await api.accountEmail('ash@example.com');
    const wrong = lastCode() === '000000' ? '000001' : '000000';
    const answers = await Promise.all(Array.from({ length: 8 }, () => problem(api.accountVerify({ request, code: wrong }))));
    expect(answers.filter((code) => code === 'wrong-code')).toHaveLength(5);
    expect(await problem(api.accountVerify({ request, code: lastCode() }))).toBe('expired');
  });

  test('a code is no use without the request it was for', async () => {
    const { request } = await api.accountEmail('gary@example.com');
    await api.accountEmail('ash@example.com');
    expect(await problem(api.accountVerify({ request, code: lastCode() === '123456' ? '654321' : lastCode() }))).toBe('wrong-code');
    expect(await problem(api.accountVerify({ code: lastCode() }))).toBe('expired');
  });

  test('stops working after 15 minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { request } = await api.accountEmail('ash@example.com');
    vi.setSystemTime(Date.now() + 15 * 60_000 + 1);
    expect(await problem(api.accountVerify({ request, code: lastCode() }))).toBe('expired');
    expect(await problem(api.accountVerify({ link: lastLink() }))).toBe('expired');
  });

  test('isn’t sent to the same address again and again', async () => {
    for (let i = 0; i < 4; i++) await api.accountEmail('ash@example.com');
    expect(await problem(api.accountEmail('ash@example.com'))).toBe('too-many-emails');
    expect(sent).toHaveLength(4);
    await api.accountEmail('misty@example.com');
  });

  test('nothing in the database can be used to sign in', async () => {
    const { request } = await api.accountEmail('ash@example.com');
    const stored = JSON.stringify(await services.db('SELECT * FROM logins'));
    for (const secret of [request, lastLink(), `"${lastCode()}"`]) expect(stored).not.toContain(secret);
  });

  test('when it can’t be sent, says so', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    services.mail = async () => Promise.reject(new Error('no'));
    expect(await problem(api.accountEmail('ash@example.com'))).toBe('email-failed');
  });

  test('the store reviewers’ account signs in with its own code and gets no email', async () => {
    services.vars.REVIEW_LOGIN = 'Review@PokeFire.app 314159';
    const { request } = await api.accountEmail('review@pokefire.app');
    expect(sent).toHaveLength(0);
    expect(await problem(api.accountVerify({ request, code: '000000' }))).toBe('wrong-code');
    expect((await api.accountVerify({ request, code: '314159' })).user.email).toBe('review@pokefire.app');
    await byEmail('ash@example.com');
    expect(sent).toHaveLength(1);
  });

  test.each([
    ['ash@example.com', 'ash@example.com'],
    ['  ASH+cards@Mail.Example.co.uk ', 'ash+cards@mail.example.co.uk'],
    ['ash', null],
    ['ash@example', null],
    ['a@b.com, c@d.com', null],
    ['ash@example.com\nbcc: x@y.com', null],
    [null, null],
  ])('address %j', (typed, clean) => expect(cleanEmail(typed)).toBe(clean));
});

describe('Google', () => {
  test('signs in, to the same account as an email to that address', async () => {
    const emailed = await byEmail('ash@gmail.com');
    expect((await google()).vault.vaultId).toBe(emailed.vault.vaultId);
    // From then on it's the Google account that counts, whatever its address.
    expect((await google({ email: 'ketchum@gmail.com' })).user.email).toBe('ash@gmail.com');
  });

  test.each([
    ['for another site', { aud: 'other' }],
    ['not from Google', { iss: 'https://evil.example' }],
    ['expired', { exp: Date.now() / 1000 - 3600 }],
    ['from somebody else’s sign-in', { nonce: 'x'.repeat(64) }],
    ['without a nonce', { nonce: undefined }],
  ])('refuses a token %s', async (_name, over) => expect(await problem(google(over))).toBe('google-failed'));

  test('refuses a forged or unsigned token', async () => {
    expect(await problem(google({}, { key: stranger }))).toBe('google-failed');
    expect(await problem(google({}, { head: { alg: 'none' } }))).toBe('google-failed');
    expect(await problem(google({}, { head: { alg: 'HS256', kid: 'k1' } }))).toBe('google-failed');
    for (const credential of [undefined, '', 'a.b.c', '..', 5]) expect(await problem(api.accountGoogle({ credential, nonce: NONCE }))).toBe('google-failed');
  });

  test('doesn’t open an account by an address that Google can’t vouch for', async () => {
    await byEmail('ash@yahoo.com');
    expect(await problem(google({ email: 'ash@yahoo.com' }))).toBe('use-email');
    expect(await problem(google({ email_verified: false }))).toBe('use-email');
    expect((await google({ sub: 'g-2', email: 'ash@pallet.town', hd: 'pallet.town' })).user.email).toBe('ash@pallet.town');
  });

  test('is off until it’s set up', async () => {
    expect((await api.config()).google).toBe(CLIENT);
    services.vars = {};
    expect((await api.config()).google).toBe(null);
    expect(await problem(google())).toBe('google-off');
  });

  test('coming back from Google or an email', () => {
    const trip = { state: 's1', nonce: NONCE };
    expect(readArrival('#id_token=abc&state=s1', trip)).toEqual({ kind: 'google', credential: 'abc', nonce: NONCE });
    expect(readArrival('#id_token=abc&state=other', trip).kind).toBe('problem');
    expect(readArrival('#id_token=abc&state=s1', null).kind).toBe('problem');
    expect(readArrival('#error=access_denied', trip).kind).toBe('nothing');
    expect(readArrival('#error=server_error', trip).kind).toBe('problem');
    expect(readArrival('#link=xyz', null)).toEqual({ kind: 'link', link: 'xyz' });
    expect(readArrival('', null).kind).toBe('nothing');
  });
});

describe('usernames', () => {
  test('belong to one person, whatever the capitals', async () => {
    const ash = await byEmail('ash@example.com');
    const gary = await byEmail('gary@example.com');
    expect((await api.accountUsername(ash.session, 'Ash_K')).user.username).toBe('ash_k');
    expect(await problem(api.accountUsername(gary.session, 'ASH_k'))).toBe('taken');
    await api.accountUsername(ash.session, 'ash_k'); // their own
    await api.accountUsername(ash.session, 'ash2');
    await api.accountUsername(gary.session, 'ash_k');
    expect((await api.account(gary.session)).user).toEqual({ email: 'gary@example.com', username: 'ash_k', billing: expect.stringMatching(/^pf[0-9a-f]{30}$/) });
  });

  test.each(['ab', 'a'.repeat(21), 'a b c', 'ash!', 'ásh', '', '<b>x</b>'])('not %j', async (name) => {
    expect(await problem(api.accountUsername((await byEmail()).session, name))).toBe('bad-username');
  });

  test('not one that looks like ours', async () => {
    expect(await problem(api.accountUsername((await byEmail()).session, 'Admin'))).toBe('taken');
  });

  test('are tidied up as they’re typed', () => {
    expect(tidyUsername('Ash Ketchum!')).toBe('ash_ketchum');
    expect(tidyUsername('x'.repeat(30))).toHaveLength(20);
    expect(codeDigits(' 123 456 7')).toBe('123456');
    expect(stillWaiting(null)).toBe(false);
    expect(stillWaiting({ at: 1000 }, 1000 + 14 * 60_000)).toBe(true);
    expect(stillWaiting({ at: 1000 }, 1000 + 16 * 60_000)).toBe(false);
  });
});

describe('a session', () => {
  test('is needed for everything in the account', async () => {
    for (const session of [undefined, 'x', 'a'.repeat(40)]) {
      for (const call of [api.account, api.accountUsername, api.accountVault, api.accountSignOut, api.accountDelete]) expect(await problem(call(session, 'ash'))).toBe('signed-out');
    }
  });

  test('ends when you sign out, on that device only', async () => {
    const [a, b] = [await byEmail(), await byEmail()];
    await api.accountSignOut(a.session);
    expect(await problem(api.account(a.session))).toBe('signed-out');
    expect((await api.account(b.session)).user.email).toBe('ash@example.com');
  });

  test('isn’t stored as it is', async () => {
    const { session } = await byEmail();
    expect(JSON.stringify(await services.db('SELECT * FROM sessions'))).not.toContain(session);
  });
});

describe('on a device', () => {
  test('cards that were there before signing in become the account’s', async () => {
    const p = await phone();
    await p.store.collection.addCard(card(), HOLO);
    await p.store.backup.syncNow();
    const { code } = p.store.backupState();
    await signIn(p);
    expect(p.store.accountUser()).toEqual({ email: 'ash@example.com', username: null, billing: expect.stringMatching(/^pf[0-9a-f]{30}$/) });
    expect(p.store.backupState().code).toBe(code); // the same backup
    const tablet = await phone();
    await signIn(tablet);
    expect(copies(tablet)).toBe(1);
  });

  test('two devices’ cards come together, and stay in step', async () => {
    const [p, tablet] = [await phone(), await phone()];
    await p.store.collection.addCard(card('sv03.5-199'), HOLO);
    await tablet.store.collection.addCard(card('sv03.5-6'), HOLO);
    await signIn(p);
    await p.store.backup.syncNow();
    await signIn(tablet);
    await p.store.backup.syncNow();
    expect([copies(p), copies(tablet)]).toEqual([2, 2]);
    await tablet.store.collection.addCard(card('sv03.5-7'), HOLO);
    await tablet.store.backup.syncNow();
    await p.store.backup.syncNow();
    expect(copies(p)).toBe(3);
  });

  test('signing in with no cards makes an empty backup that the first one goes to', async () => {
    const p = await phone();
    await signIn(p);
    await p.store.collection.addCard(card(), HOLO);
    await p.store.backup.syncNow();
    const tablet = await phone();
    await signIn(tablet);
    expect(copies(tablet)).toBe(1);
  });

  test('signing out takes the cards off it, and signing in brings them back', async () => {
    const p = await phone();
    await p.store.collection.addCard(card(), HOLO);
    await signIn(p);
    await p.store.account.signOut();
    expect(p.store.accountUser()).toBe(null);
    expect([copies(p), p.store.backupState().code]).toEqual([0, null]);
    await until(async () => (await services.db('SELECT * FROM sessions')).length === 0);
    await signIn(p);
    expect(copies(p)).toBe(1);
  });

  test('the next person to sign in doesn’t get the last one’s cards', async () => {
    const p = await phone();
    await p.store.collection.addCard(card(), HOLO);
    await signIn(p, 'ash@example.com');
    await p.store.account.signOut();
    await signIn(p, 'gary@example.com');
    await p.store.backup.syncNow();
    expect(copies(p)).toBe(0);
  });

  test('signing out won’t lose cards that aren’t backed up, unless told to', async () => {
    const p = await phone();
    await signIn(p);
    p.online.is = false;
    await p.store.collection.addCard(card(), HOLO);
    await expect(p.store.account.signOut()).rejects.toMatchObject({ code: 'unsaved', count: 1 });
    expect(copies(p)).toBe(1);
    expect(p.store.accountUser()).not.toBe(null);
    await p.store.account.signOut({ force: true });
    expect(copies(p)).toBe(0);
  });

  test('a recovery code’s cards go to the account that’s signed in', async () => {
    const old = await phone();
    await old.store.collection.addCard(card('sv03.5-6'), HOLO);
    await old.store.backup.syncNow();
    const p = await phone();
    await p.store.collection.addCard(card('sv03.5-7'), HOLO);
    await signIn(p);
    await p.store.backup.restore(old.store.backupState().code);
    await p.store.backup.syncNow();
    const tablet = await phone();
    await signIn(tablet);
    expect(copies(tablet)).toBe(2);
  });

  test('one backup can’t be taken over by a second account', async () => {
    const p = await phone();
    await p.store.collection.addCard(card(), HOLO);
    await signIn(p, 'ash@example.com');
    await p.store.backup.syncNow();
    const other = await phone();
    await other.store.backup.restore(p.store.backupState().code);
    await signIn(other, 'gary@example.com');
    await other.store.collection.addCard(card('sv03.5-7'), HOLO);
    await other.store.backup.syncNow();
    await p.store.backup.syncNow();
    expect([copies(p), copies(other)]).toEqual([1, 2]);
  });

  test('after the backup is deleted, a new one is the account’s too', async () => {
    const p = await phone();
    await p.store.collection.addCard(card(), HOLO);
    await signIn(p);
    await p.store.backup.deleteCloud();
    await p.store.backup.turnOn();
    const tablet = await phone();
    await signIn(tablet);
    expect(copies(tablet)).toBe(1);
  });

  test('deleting the account deletes its backup, and leaves the cards', async () => {
    const p = await phone();
    await p.store.collection.addCard(card(), HOLO);
    await signIn(p);
    await p.store.account.setUsername('ash_k');
    await p.store.account.remove();
    expect([p.store.accountUser(), copies(p), p.store.backupState().state]).toEqual([null, 1, 'off']);
    const again = await byEmail();
    expect(again.user.username).toBe(null);
    expect((await api.vaultSync(again.vault.token, {})).records).toEqual([]);
    await api.accountUsername(again.session, 'ash_k'); // free again
  });

  test('a username is the name for sharing, unless there’s one already', async () => {
    const p = await phone();
    await signIn(p);
    await p.store.account.setUsername('ash_k');
    expect(p.store.getSetting('name')).toBe('ash_k');
    await p.store.account.setUsername('ash_2');
    expect(p.store.getSetting('name')).toBe('ash_2');
    await p.store.setSetting('name', 'Champion');
    await p.store.account.setUsername('ash_3');
    expect(p.store.getSetting('name')).toBe('Champion');
    expect(p.store.accountUser().username).toBe('ash_3');
  });

  test('signed out from the server’s side, it notices and keeps the cards', async () => {
    const p = await phone();
    await p.store.collection.addCard(card(), HOLO);
    await signIn(p);
    await services.db('DELETE FROM sessions');
    await p.store.account.refresh().catch(() => {});
    expect([p.store.accountUser(), copies(p)]).toEqual([null, 1]);
  });
});
