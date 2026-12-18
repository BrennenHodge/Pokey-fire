const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

/** Random lowercase letters and digits. Uses real randomness where the platform has it. */
export function randomId(length = 24) {
  const bytes = new Uint8Array(length);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}
