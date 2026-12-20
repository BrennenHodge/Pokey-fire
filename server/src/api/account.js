// Signing in, with Google or an email, and the account itself. The app works without one: an account
// is a way to a backup (see vault.js) that doesn't need a recovery code, and a username.
import * as accounts from '../accounts.js';
import { readGoogleToken } from '../google.js';
import { HttpError, readJson, slowDown } from '../http.js';
import { randomId, sha256 } from '../secrets.js';
import { signInEmail } from '../signInEmail.js';
import { destroyVault, fullToken, parseToken } from './vault.js';

const MAX_BODY = 16 * 1024;

const signedOut = () => new HttpError(401, 'You’ve been signed out. Sign in again.', 'signed-out');

/** What the app gets to know about an account. `billing` is who they are to RevenueCat: not the account's own id, which stays here. */
const visible = async ({ id, email, username }) => ({ email, username, billing: `pf${(await sha256(`billing:${id}`)).slice(0, 30)}` });

async function signedIn({ request, services }) {
  const [, session] = /^Bearer ([a-z0-9]{40})$/.exec(request.headers.get('authorization')) || [];
  const user = session && (await accounts.bySession(services.db, session));
  if (!user) throw signedOut();
  return { user, session };
}

/** Google only sends people back to addresses it has been told about. */
export const googleClient = (vars, hostname) => (['pokefire.app', 'localhost'].includes(hostname) && vars.GOOGLE_CLIENT_ID) || null;

/**
 * The way into an account's backup: { vaultId, token }. An account without one takes over the backup that
 * this device already has (`offered`, its token), or else gets a new one.
 */
async function vaultOf(user, offered, { services, ip }, again = true) {
  if (user.vault) {
    const { token } = await services.vault(user.vault).addToken({});
    if (token) return { vaultId: user.vault, token: fullToken(user.vault, token) };
  }
  const own = parseToken(offered);
  if (own && !(await services.vault(own.vaultId).check(own.token)) && (await accounts.setVault(services.db, user, own.vaultId, user.vault))) {
    return { vaultId: own.vaultId, token: offered };
  }
  if (!(await services.budget.take('vaults', ip))) throw new HttpError(429, 'That’s all the accounts we can open today. Please try again tomorrow.', 'daily-limit');
  const vaultId = randomId(16);
  const { token } = await services.vault(vaultId).create();
  if (await accounts.setVault(services.db, user, vaultId, user.vault)) return { vaultId, token: fullToken(vaultId, token) };
  // Another device got there first.
  await services.vault(vaultId).destroy({ token });
  const now = await accounts.byId(services.db, user.id);
  if (!now || !again) throw signedOut();
  return vaultOf(now, null, { services, ip }, false);
}

async function welcome(context, user, offered) {
  const vault = await vaultOf(user, offered, context);
  return [200, { session: await accounts.startSession(context.services.db, user), user: await visible(user), vault }];
}

// ---- Getting in ----

async function google(context) {
  const { services, request, url, ip } = context;
  await slowDown(services, 'account', ip);
  const clientId = googleClient(services.vars, url.hostname);
  if (!clientId) throw new HttpError(404, 'Signing in with Google isn’t available here.', 'google-off');
  const { credential, nonce, vault } = await readJson(request, MAX_BODY);
  const found = await readGoogleToken(credential, { clientId, nonce });
  if (!found) throw new HttpError(401, 'Signing in with Google didn’t work. Please try again.', 'google-failed');
  const user = await accounts.forGoogle(services.db, found);
  if (!user) throw new HttpError(409, 'Google can’t confirm that email address. Use your email to sign in instead.', 'use-email');
  return welcome(context, user, vault);
}

// The page that asked, or for the phone apps, this site. (On localhost the page and this server use different ports.)
function siteOf({ request, url }) {
  const origin = request.headers.get('origin');
  return url.hostname === 'localhost' && /^http:\/\/localhost(:\d+)?$/.test(origin) ? origin : url.origin;
}

async function sendEmail(context) {
  const { services, request, ip } = context;
  await slowDown(services, 'account', ip);
  const email = accounts.cleanEmail((await readJson(request, MAX_BODY)).email);
  if (!email) throw new HttpError(400, 'That email address doesn’t look right.', 'bad-email');
  if (!(await services.budget.take('emails', ip))) throw new HttpError(429, 'That’s all the emails we can send today. Please try again tomorrow.', 'daily-limit');
  const review = accounts.reviewLogin(services.vars);
  const forReview = review?.email === email;
  const login = await accounts.startLogin(services.db, email, undefined, forReview ? review.code : null);
  if (!login) throw new HttpError(429, 'We’ve sent a few emails to that address already. Check your spam folder, or try again in 15 minutes.', 'too-many-emails');
  if (forReview) return [200, { request: login.id }];
  try {
    // After the #, so it isn't sent to any server or kept in any log.
    await services.mail(signInEmail({ to: email, url: `${siteOf(context)}/signin#link=${login.link}`, code: login.code }));
  } catch (err) {
    console.error('email not sent', err);
    throw new HttpError(502, 'The email couldn’t be sent. Please try again in a minute.', 'email-failed');
  }
  return [200, { request: login.id }];
}

const linkExpired = () => new HttpError(401, 'That link has expired or was already used. Get a new one.', 'expired');

async function lookAtLink({ services, request, ip }) {
  await slowDown(services, 'account', ip);
  const email = await accounts.linkEmail(services.db, (await readJson(request, MAX_BODY)).link);
  if (!email) throw linkExpired();
  return [200, { email }];
}

async function useEmail(context) {
  const { services, request, ip } = context;
  await slowDown(services, 'account', ip);
  const { link, request: id, code, vault } = await readJson(request, MAX_BODY);
  let email;
  if (link) {
    email = await accounts.useLink(services.db, link);
    if (!email) throw linkExpired();
  } else {
    const result = await accounts.useCode(services.db, id, String(code ?? '').replace(/\s/g, ''));
    if (result.error === 'wrong') throw new HttpError(401, 'That code isn’t right. Check it and try again.', 'wrong-code');
    if (result.error) throw new HttpError(401, 'That code has expired. Get a new one.', 'expired');
    ({ email } = result);
  }
  return welcome(context, await accounts.forEmail(services.db, email), vault);
}

// ---- Signed in ----

async function me(context) {
  return [200, { user: await visible((await signedIn(context)).user) }];
}

async function username(context) {
  const { services, request, ip } = context;
  await slowDown(services, 'account', ip);
  const { user } = await signedIn(context);
  const wanted = String((await readJson(request, MAX_BODY)).username ?? '').trim().toLowerCase();
  const problem = await accounts.setUsername(services.db, user, wanted);
  if (problem === 'taken') throw new HttpError(409, 'That username is taken. Try another.', 'taken');
  if (problem) throw new HttpError(400, 'Use 3 to 20 letters, numbers or underscores.', 'bad-username');
  return [200, { user: await visible({ ...user, username: wanted }) }];
}

async function vault(context) {
  await slowDown(context.services, 'account', context.ip);
  const { user } = await signedIn(context);
  return [200, await vaultOf(user, null, context)];
}

async function signOut(context) {
  const { session } = await signedIn(context);
  await accounts.endSession(context.services.db, session);
  return [200, { signedOut: true }];
}

async function remove(context) {
  const { services, ip } = context;
  await slowDown(services, 'account', ip);
  const { user } = await signedIn(context);
  if (user.vault) {
    const { token } = await services.vault(user.vault).addToken({});
    if (token) await destroyVault(services, user.vault, token);
  }
  await accounts.remove(services.db, user);
  return [200, { removed: true }];
}

export const routes = [
  { method: 'POST', path: '/api/account/google', handler: google },
  { method: 'POST', path: '/api/account/email', handler: sendEmail },
  { method: 'POST', path: '/api/account/email/link', handler: lookAtLink },
  { method: 'POST', path: '/api/account/email/verify', handler: useEmail },
  { method: 'GET', path: '/api/account', handler: me },
  { method: 'DELETE', path: '/api/account', handler: remove },
  { method: 'POST', path: '/api/account/username', handler: username },
  { method: 'POST', path: '/api/account/vault', handler: vault },
  { method: 'POST', path: '/api/account/signout', handler: signOut },
];
