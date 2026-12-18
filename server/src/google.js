// "Continue with Google". Google sends the browser back with a signed ID token, and this checks it
// (https://developers.google.com/identity/openid-connect/openid-connect#validatinganidtoken).
// Nothing here is secret: the client id is public, and the signature can only be Google's.
import { sameHash, sha256 } from './secrets.js';

const KEYS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const KEYS_LAST = 60 * 60 * 1000;
const SKEW = 60; // seconds that clocks may differ
const ALGORITHM = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };

let keys = { at: 0, list: [] };

async function keyFor(kid, now) {
  const stale = now - keys.at > KEYS_LAST;
  // Google changes its keys now and then. A made-up one mustn't have us ask again and again.
  if (stale || (!keys.list.some((key) => key.kid === kid) && now - keys.at > 60_000)) {
    const response = await fetch(KEYS_URL, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Google’s keys: ${response.status}`);
    keys = { at: now, list: (await response.json()).keys };
  }
  return keys.list.find((key) => key.kid === kid) ?? null;
}

const bytes = (part) => Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0));
const json = (part) => JSON.parse(new TextDecoder().decode(bytes(part)));

/**
 * { sub, email, sure } from a token meant for us, or null. `nonce` is what the browser made up when it
 * set out: the token has its hash, so a token somebody else got can't be slipped in.
 * sure: Google runs this address, so whoever has the Google account has the address too.
 */
export async function readGoogleToken(token, { clientId, nonce, now = Date.now() }) {
  let head;
  let claims;
  let signature;
  const parts = typeof token === 'string' && token.length < 8192 ? token.split('.') : [];
  try {
    [head, claims, signature] = [json(parts[0]), json(parts[1]), bytes(parts[2])];
  } catch {
    return null;
  }
  if (parts.length !== 3 || head?.alg !== 'RS256' || !claims) return null;
  const jwk = await keyFor(head.kid, now);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e }, ALGORITHM, false, ['verify']);
  if (!(await crypto.subtle.verify(ALGORITHM, key, signature, new TextEncoder().encode(`${parts[0]}.${parts[1]}`)))) return null;

  const { iss, aud, exp, sub, email, email_verified: verified, hd } = claims;
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(iss) || aud !== clientId) return null;
  if (!(exp > now / 1000 - SKEW) || typeof sub !== 'string' || !sub) return null;
  if (typeof nonce !== 'string' || nonce.length < 20 || !sameHash(String(claims.nonce), await sha256(nonce))) return null;
  if (typeof email !== 'string') return null;
  return { sub, email: email.trim().toLowerCase(), sure: verified === true && (/@gmail\.com$/i.test(email) || Boolean(hd)) };
}
