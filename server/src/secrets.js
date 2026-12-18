// Random ids and keys, and checking them.

// 32 characters, so every byte maps to one without favouring any. No l or o: people read these out.
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

/** An unguessable string, 5 bits a character. */
export const randomId = (length) => [...crypto.getRandomValues(new Uint8Array(length))].map((byte) => ALPHABET[byte & 31]).join('');

export async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Compares two hashes in the same time whether or not they match. */
export function sameHash(a, b) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}
