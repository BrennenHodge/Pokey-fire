// Recovery codes. A backup is opened by its token, "<vault id>-<secret>" (16 and 32 characters of
// the alphabet below). The code is the same characters plus a checksum, in groups of four.

const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
const ID_LENGTH = 16;
const SECRET_LENGTH = 32;
const CHECK_LENGTH = 4;

function checksum(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  h ^= h >>> 15;
  return Array.from({ length: CHECK_LENGTH }, (_, i) => ALPHABET[(h >>> (i * 5)) & 31]).join('');
}

export function toCode(token) {
  const body = token.replace('-', '');
  return (body + checksum(body)).toUpperCase().match(/.{4}/g).join('-');
}

/** { vaultId, token }, or an error message meant for the person typing. */
export function fromCode(code) {
  // Spaces and dashes don't matter, and l or 1 can only be a misread i.
  const text = String(code ?? '').toLowerCase().replace(/[\s\-–—]/g, '').replace(/[l1]/g, 'i');
  const body = text.slice(0, ID_LENGTH + SECRET_LENGTH);
  if (text.length !== ID_LENGTH + SECRET_LENGTH + CHECK_LENGTH) throw new Error('That code isn’t complete. It has 13 groups of 4 characters.');
  if ([...text].some((ch) => !ALPHABET.includes(ch)) || checksum(body) !== text.slice(body.length)) {
    throw new Error('That code isn’t right. Check for a mistyped character.');
  }
  return { vaultId: body.slice(0, ID_LENGTH), token: `${body.slice(0, ID_LENGTH)}-${body.slice(ID_LENGTH)}` };
}
