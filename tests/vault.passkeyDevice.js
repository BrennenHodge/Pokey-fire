// A pretend phone with a passkey, for the vault tests: it signs like a real one (ES256, no attestation).
import { createHash, webcrypto } from 'node:crypto';

const b64 = (data) => Buffer.from(data).toString('base64url');
const sha = (data) => createHash('sha256').update(data).digest();

// Just enough CBOR to describe a key: small numbers, text, bytes and maps.
function cbor(value) {
  const head = (major, n) => (n < 24 ? [(major << 5) | n] : n < 256 ? [(major << 5) | 24, n] : [(major << 5) | 25, n >> 8, n & 255]);
  if (typeof value === 'number') return Buffer.from(value < 0 ? head(1, -1 - value) : head(0, value));
  if (typeof value === 'string') return Buffer.concat([Buffer.from(head(3, Buffer.byteLength(value))), Buffer.from(value)]);
  if (value instanceof Uint8Array) return Buffer.concat([Buffer.from(head(2, value.length)), value]);
  return Buffer.concat([Buffer.from(head(5, value.size)), ...[...value].flatMap(([k, v]) => [cbor(k), cbor(v)])]);
}

// WebAuthn signatures are DER, WebCrypto's are two plain 32-byte numbers.
function der(raw) {
  const part = (n) => {
    let start = 0;
    while (start < n.length - 1 && n[start] === 0) start++;
    const digits = Buffer.from(n.subarray(start));
    const body = digits[0] & 0x80 ? Buffer.concat([Buffer.from([0]), digits]) : digits;
    return Buffer.concat([Buffer.from([2, body.length]), body]);
  };
  const body = Buffer.concat([part(raw.subarray(0, 32)), part(raw.subarray(32))]);
  return Buffer.concat([Buffer.from([0x30, body.length]), body]);
}

export async function passkeyDevice({ origin, id = b64(webcrypto.getRandomValues(new Uint8Array(32))) }) {
  const { privateKey, publicKey } = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const jwk = await webcrypto.subtle.exportKey('jwk', publicKey);
  const point = (n) => Buffer.from(n, 'base64url');
  const cose = cbor(new Map([[1, 2], [3, -7], [-1, 1], [-2, point(jwk.x)], [-3, point(jwk.y)]]));
  let counter = 0;

  const USER_PRESENT_AND_VERIFIED = 0x05;
  const HAS_KEY = 0x40;
  function authenticatorData(rpId, flags) {
    const count = Buffer.alloc(4);
    count.writeUInt32BE(++counter);
    return Buffer.concat([sha(rpId), Buffer.from([flags]), count]);
  }
  const clientData = (type, challenge) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  const credential = (response) => ({ id, rawId: id, type: 'public-key', clientExtensionResults: {}, response });

  return {
    id,
    async register({ challenge, rp }) {
      const rawId = Buffer.from(id, 'base64url');
      const authData = Buffer.concat([authenticatorData(rp.id, USER_PRESENT_AND_VERIFIED | HAS_KEY), Buffer.alloc(16), Buffer.from([0, rawId.length]), rawId, cose]);
      const attestationObject = cbor(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]));
      return credential({ clientDataJSON: b64(clientData('webauthn.create', challenge)), attestationObject: b64(attestationObject), transports: ['internal'] });
    },
    async login({ challenge, rpId }) {
      const authData = authenticatorData(rpId, USER_PRESENT_AND_VERIFIED);
      const json = clientData('webauthn.get', challenge);
      const raw = await webcrypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, Buffer.concat([authData, sha(json)]));
      return credential({ clientDataJSON: b64(json), authenticatorData: b64(authData), signature: b64(der(Buffer.from(raw))) });
    },
  };
}
