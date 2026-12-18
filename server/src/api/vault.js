// Collection backup. A vault is opened by a token, "<vault id>-<secret>", which is also the owner's
// recovery code. A passkey can be added as another way in, and so can an account (see account.js).
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse } from '@simplewebauthn/server';
import { HttpError, readJson, slowDown } from '../http.js';
import { randomId, sha256 } from '../secrets.js';

const MAX_SYNC_BYTES = 2 * 1024 * 1024;
const MAX_SYNC_RECORDS = 250;
const MAX_SYNC_META = 20;
const MAX_PASSKEY_BYTES = 32 * 1024;
const CHALLENGE_SECONDS = 300;

const PROBLEMS = {
  unknown: [404, 'This backup no longer exists.', 'unknown-vault'],
  'wrong-token': [401, 'That recovery code isn’t right.', 'wrong-token'],
  full: [413, 'This backup is full.', 'full'],
  'too-many-passkeys': [400, 'This backup already has as many passkeys as it can hold.', 'too-many-passkeys'],
};

/** Passes a vault's answer through, unless it's a problem. */
function unwrap(result) {
  if (result?.error) throw new HttpError(...PROBLEMS[result.error]);
  return result;
}

export const fullToken = (vaultId, secret) => `${vaultId}-${secret}`;

/** { vaultId, token } from a full token, or null. */
export function parseToken(text) {
  const [, vaultId, token] = /^([a-z0-9]{16})-([a-z0-9]{32})$/.exec(text) || [];
  return vaultId ? { vaultId, token } : null;
}

function signedIn({ request, services }) {
  const header = request.headers.get('authorization');
  const parsed = header?.startsWith('Bearer ') && parseToken(header.slice(7));
  if (!parsed) throw new HttpError(...PROBLEMS['wrong-token']);
  return { ...parsed, vault: services.vault(parsed.vaultId) };
}

async function take(services, ...what) {
  if (!(await services.budget.take(...what))) throw new HttpError(429, 'That’s all the backing up we can do today. Please try again tomorrow.', 'daily-limit');
}

async function create({ ip, services }) {
  await slowDown(services, 'vault', ip);
  await take(services, 'vaults', ip);
  const vaultId = randomId(16);
  const { token } = await services.vault(vaultId).create();
  return [200, { vaultId, token: fullToken(vaultId, token) }];
}

async function sync(context) {
  const { vaultId, vault, token } = signedIn(context);
  const { services, ip } = context;
  await slowDown(services, 'sync', vaultId);
  await slowDown(services, 'sync', ip);
  const { since, records = [], meta = {} } = await readJson(context.request, MAX_SYNC_BYTES);
  if (!Array.isArray(records) || !meta || typeof meta !== 'object' || Array.isArray(meta)) throw new HttpError(400, 'That backup couldn’t be read.', 'bad-request');
  const settings = Object.keys(meta).length;
  if (records.length > MAX_SYNC_RECORDS || settings > MAX_SYNC_META) throw new HttpError(413, 'That’s too much to send at once.', 'too-large');
  // Everything saved costs money to store, so there's a limit to it, for people who can get in.
  if (records.length + settings) {
    unwrap(await vault.check(token));
    await take(services, 'records', ip, records.length + settings, vaultId);
  }
  return [200, unwrap(await vault.sync({ token, since, records, meta }))];
}

const passkeyKey = async (credentialId) => `passkey:${await sha256(credentialId)}`;

/** Deletes a backup, and the links from its passkeys. */
export async function destroyVault({ vault, kv }, vaultId, token) {
  const { passkeys } = unwrap(await vault(vaultId).destroy({ token }));
  for (const id of passkeys) {
    const key = await passkeyKey(id);
    if ((await kv.get(key)) === vaultId) await kv.delete(key);
  }
}

async function destroy(context) {
  const { vaultId, token } = signedIn(context);
  await slowDown(context.services, 'vault', context.ip);
  await destroyVault(context.services, vaultId, token);
  return [200, { removed: true }];
}

// Passkeys belong to a site. That is the address this request came to, so the page must be on the
// same one. (On localhost the page and this server use different ports.)
function site({ request, url }) {
  const origin = request.headers.get('origin') || url.origin;
  const samePlace = url.hostname === 'localhost' ? /^http:\/\/localhost(:\d+)?$/.test(origin) : origin === url.origin;
  if (!samePlace) throw new HttpError(403, 'Passkeys only work on the Poke Fire website.', 'wrong-site');
  return { rpID: url.hostname, origin };
}

// A challenge is good for one use within a few minutes, and only for what it was issued for.
const challengeKey = (challenge) => `challenge:${challenge}`;

async function issue(options, purpose, kv) {
  await kv.put(challengeKey(options.challenge), purpose, { ttl: CHALLENGE_SECONDS });
  return [200, { options }];
}

async function answeredChallenge(response, purpose, kv) {
  let challenge;
  try {
    const clientData = response.response.clientDataJSON.replace(/-/g, '+').replace(/_/g, '/');
    ({ challenge } = JSON.parse(atob(clientData)));
  } catch {}
  if (typeof challenge !== 'string' || !/^[\w-]{20,200}$/.test(challenge)) throw passkeyFailed();
  if ((await kv.get(challengeKey(challenge))) !== purpose) throw passkeyFailed();
  await kv.delete(challengeKey(challenge));
  return challenge;
}

const passkeyFailed = () => new HttpError(401, 'That passkey didn’t work. Please try again.', 'passkey-failed');

// The library throws on anything malformed or forged. Its messages are for logs, not people.
async function verified(check) {
  try {
    const result = await check;
    if (result.verified) return result;
  } catch (err) {
    console.warn('passkey rejected:', err.message);
  }
  throw passkeyFailed();
}

async function registerOptions(context) {
  const { vaultId, vault, token } = signedIn(context);
  await slowDown(context.services, 'vault', context.ip);
  unwrap(await vault.check(token));
  const options = await generateRegistrationOptions({
    rpName: 'Poke Fire',
    rpID: site(context).rpID,
    userName: 'My card collection',
    userID: new TextEncoder().encode(vaultId),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  return issue(options, `register:${vaultId}`, context.services.kv);
}

async function register(context) {
  const { vaultId, vault, token } = signedIn(context);
  await slowDown(context.services, 'vault', context.ip);
  const { kv } = context.services;
  const { rpID, origin } = site(context);
  const { response } = await readJson(context.request, MAX_PASSKEY_BYTES);
  const expectedChallenge = await answeredChallenge(response, `register:${vaultId}`, kv);
  const { registrationInfo } = await verified(verifyRegistrationResponse({ response, expectedChallenge, expectedOrigin: origin, expectedRPID: rpID }));
  const { id, publicKey, counter, transports = [] } = registrationInfo.credential;
  // A passkey opens one backup. Anyone can make up an id, so it mustn't take over somebody else's.
  const owner = await kv.get(await passkeyKey(id));
  if (owner && owner !== vaultId && (await context.services.vault(owner).passkey(id))) throw passkeyFailed();
  unwrap(await vault.addPasskey({ token, id, publicKey, counter, transports }));
  await kv.put(await passkeyKey(id), vaultId);
  return [200, { saved: true }];
}

async function loginOptions(context) {
  await slowDown(context.services, 'vault', context.ip);
  const options = await generateAuthenticationOptions({ rpID: site(context).rpID, userVerification: 'required' });
  return issue(options, 'login', context.services.kv);
}

async function login(context) {
  await slowDown(context.services, 'vault', context.ip);
  const { kv } = context.services;
  const { rpID, origin } = site(context);
  const { response } = await readJson(context.request, MAX_PASSKEY_BYTES);
  const expectedChallenge = await answeredChallenge(response, 'login', kv);
  const vaultId = await kv.get(await passkeyKey(String(response.id)));
  const vault = vaultId && context.services.vault(vaultId);
  const credential = vault && (await vault.passkey(response.id));
  if (!credential) throw new HttpError(404, 'There’s no backup for that passkey.', 'unknown-vault');
  const { authenticationInfo } = await verified(verifyAuthenticationResponse({ response, expectedChallenge, expectedOrigin: origin, expectedRPID: rpID, credential }));
  const { token } = unwrap(await vault.addToken({ passkeyId: credential.id, counter: authenticationInfo.newCounter }));
  return [200, { vaultId, token: fullToken(vaultId, token) }];
}

export const routes = [
  { method: 'POST', path: '/api/vault', handler: create },
  { method: 'DELETE', path: '/api/vault', handler: destroy },
  { method: 'POST', path: '/api/vault/sync', handler: sync },
  { method: 'POST', path: '/api/vault/passkey/register-options', handler: registerOptions },
  { method: 'POST', path: '/api/vault/passkey/register', handler: register },
  { method: 'POST', path: '/api/vault/passkey/login-options', handler: loginOptions },
  { method: 'POST', path: '/api/vault/passkey/login', handler: login },
];
