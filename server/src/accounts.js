// People's accounts: who they are, where they're signed in, and which backup (see vault.js) is theirs.
// `db` is services.db, which runs one SQL statement and resolves to its rows.
import { randomId, sameHash, sha256 } from './secrets.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const LOGIN_LASTS = 15 * MINUTE;
const MAX_CODE_TRIES = 5;
const USED = 99; // in place of a login's count of tries
const SESSION_LASTS = 365 * DAY; // since it was last used

export const USERNAME = /^[a-z0-9_]{3,20}$/;
// Names that would look like they're us, or like part of the site.
const RESERVED = new Set('about account admin administrator anonymous api app collector contact guest help legal login me mod moderator nintendo null official owner poke_fire pokefire pokemon privacy root security settings share signin signup staff support system team terms undefined user username'.split(' '));

const TABLES = [
  'CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, google TEXT UNIQUE, username TEXT UNIQUE, vault TEXT UNIQUE, created INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user TEXT NOT NULL, seen INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS sessions_by_user ON sessions (user)',
  'CREATE TABLE IF NOT EXISTS logins (id TEXT PRIMARY KEY, link TEXT NOT NULL UNIQUE, code TEXT NOT NULL, email TEXT NOT NULL, tries INTEGER NOT NULL, at INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS logins_by_email ON logins (email)',
];

// The tables are made the first time one turns out to be missing.
async function run(db, sql, ...params) {
  try {
    return await db(sql, ...params);
  } catch (err) {
    if (!/no such table/i.test(err.message)) throw err;
    for (const table of TABLES) await db(table);
    return db(sql, ...params);
  }
}

/** A tidied-up address, or null if it can't be one. */
export function cleanEmail(text) {
  const email = String(text ?? '').trim().toLowerCase();
  return email.length <= 254 && /^[^\s@<>"',;:\\()[\]]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z0-9-]{2,}$/.test(email) ? email : null;
}

// ---- Emailed links and codes ----

/** The app store reviewers' account from the REVIEW_LOGIN secret ("address 123456"): it signs in
 *  with that code and is sent no email. Null when the secret isn't set. */
export function reviewLogin(vars) {
  const [email, code] = String(vars?.REVIEW_LOGIN || '').trim().split(/\s+/);
  return email && /^\d{6}$/.test(code || '') ? { email: cleanEmail(email), code } : null;
}

const sixDigits = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
// The request's id is a secret only its device has, so the digits can't be worked out from what's stored.
const codeHash = (id, code) => sha256(`${id}:${code}`);

/** { id, link, code } for an email to this address, or null if it has had enough of them. `code` is
 *  only for the app store reviewers' account, which can't get our emails (see reviewLogin). */
export async function startLogin(db, email, now = Date.now(), fixedCode = null) {
  await run(db, 'DELETE FROM logins WHERE at < ?', now - DAY);
  const [recent] = await run(db, 'SELECT COUNT(*) AS day, COALESCE(SUM(at > ?), 0) AS lately FROM logins WHERE email = ?', now - LOGIN_LASTS, email);
  if (recent.lately >= 4 || recent.day >= 15) return null;
  const [id, link, code] = [randomId(32), randomId(40), fixedCode || sixDigits()];
  await run(db, 'INSERT INTO logins VALUES (?, ?, ?, ?, 0, ?)', await sha256(id), await sha256(link), await codeHash(id, code), email, now);
  return { id, link, code };
}

/** Whose link this is, without using it up. Mail programs open links by themselves. */
export async function linkEmail(db, link, now = Date.now()) {
  const [login] = await run(db, 'SELECT email FROM logins WHERE link = ? AND tries < ? AND at > ?', await sha256(String(link)), USED, now - LOGIN_LASTS);
  return login?.email ?? null;
}

/** Uses up a link. The email address it was sent to, or null. */
export async function useLink(db, link, now = Date.now()) {
  const [login] = await run(db, 'UPDATE logins SET tries = ? WHERE link = ? AND tries < ? AND at > ? RETURNING email', USED, await sha256(String(link)), USED, now - LOGIN_LASTS);
  return login?.email ?? null;
}

/** Uses up a code: { email }, or { error: 'expired' | 'wrong' }. Every try is counted before it's checked. */
export async function useCode(db, id, code, now = Date.now()) {
  const key = await sha256(String(id));
  const [login] = await run(db, 'UPDATE logins SET tries = tries + 1 WHERE id = ? AND tries < ? AND at > ? RETURNING email, code', key, MAX_CODE_TRIES, now - LOGIN_LASTS);
  if (!login) return { error: 'expired' };
  if (!sameHash(login.code, await codeHash(String(id), String(code)))) return { error: 'wrong' };
  const [first] = await run(db, 'UPDATE logins SET tries = ? WHERE id = ? AND tries < ? RETURNING email', USED, key, USED);
  return first ? { email: login.email } : { error: 'expired' };
}

// ---- People ----

const find = async (db, column, value) => (await run(db, `SELECT id, email, google, username, vault FROM users WHERE ${column} = ?`, value))[0] ?? null;

export const byId = (db, id) => find(db, 'id', id);

/** The account that has this verified address, made if there isn't one. */
export async function forEmail(db, email, now = Date.now()) {
  await run(db, 'INSERT INTO users (id, email, created) VALUES (?, ?, ?) ON CONFLICT (email) DO NOTHING', randomId(16), email, now);
  return find(db, 'email', email);
}

/**
 * The account for a Google identity, made if there isn't one; null if Google can't vouch for its address.
 * An account found by its address opens with this Google account from now on.
 */
export async function forGoogle(db, { sub, email, sure }, now = Date.now()) {
  const linked = await find(db, 'google', sub);
  if (linked) return linked;
  if (!sure) return null;
  const user = await forEmail(db, email, now);
  if (!user.google) await run(db, 'UPDATE OR IGNORE users SET google = ? WHERE id = ? AND google IS NULL', sub, user.id);
  return user;
}

/** Null when it's done, or why not: 'bad-username' or 'taken'. */
export async function setUsername(db, user, username) {
  if (!USERNAME.test(username)) return 'bad-username';
  if (username !== user.username && RESERVED.has(username)) return 'taken';
  const changed = await run(db, 'UPDATE OR IGNORE users SET username = ? WHERE id = ? RETURNING id', username, user.id);
  return changed.length ? null : 'taken';
}

/** Makes a backup this account's own, in place of `before`. False if it's another account's, or this one has since got another. */
export async function setVault(db, user, vaultId, before) {
  const changed = await run(db, 'UPDATE OR IGNORE users SET vault = ? WHERE id = ? AND vault IS ? RETURNING id', vaultId, user.id, before ?? null);
  return changed.length > 0;
}

export async function remove(db, user) {
  await run(db, 'DELETE FROM sessions WHERE user = ?', user.id);
  await run(db, 'DELETE FROM logins WHERE email = ?', user.email);
  await run(db, 'DELETE FROM users WHERE id = ?', user.id);
}

// ---- Sessions ----

export async function startSession(db, user, now = Date.now()) {
  const session = randomId(40);
  await run(db, 'DELETE FROM sessions WHERE user = ? AND seen < ?', user.id, now - SESSION_LASTS);
  await run(db, 'INSERT INTO sessions VALUES (?, ?, ?)', await sha256(session), user.id, now);
  return session;
}

/** Who is signed in with this, or null. */
export async function bySession(db, session, now = Date.now()) {
  const hash = await sha256(session);
  const [row] = await run(db, 'SELECT user, seen FROM sessions WHERE hash = ? AND seen > ?', hash, now - SESSION_LASTS);
  if (!row) return null;
  if (now - row.seen > DAY) await run(db, 'UPDATE sessions SET seen = ? WHERE hash = ?', now, hash);
  return byId(db, row.user);
}

export async function endSession(db, session) {
  await run(db, 'DELETE FROM sessions WHERE hash = ?', await sha256(session));
}
