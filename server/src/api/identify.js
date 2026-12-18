import { HttpError, readJson } from '../http.js';
import { matchReading } from '../identify.js';
import { identifyProvider, readCard, ReaderError } from '../readers/index.js';
import { sha256 } from '../secrets.js';

const MAX_IMAGE = 4 * 1024 * 1024;
const MAX_BODY = 6 * 1024 * 1024; // the same photo as base64, and a little room

const LIMITS = {
  'too-fast': 'That’s a lot of scans at once. Wait a minute and try again.',
  'device-limit': 'You’ve used all of today’s scans. You can still search for cards.',
  'daily-limit': 'Scanning is taking a break until tomorrow. You can still search for cards.',
};

// What the first bytes of each kind of picture look like, as base64.
const KINDS = [
  ['image/jpeg', /^\/9j\//],
  ['image/png', /^iVBORw0KGgo/],
  ['image/webp', /^UklGR.{6}XRUJQ/],
];

/** -> { image (base64), mediaType }, going by what the file is rather than what the request calls it. */
export function checkImage(value) {
  const image = typeof value === 'string' ? value.replace(/^data:[^,]{0,60},/, '') : '';
  const kind = KINDS.find(([, start]) => start.test(image));
  if (!kind || image.length * 0.75 > MAX_IMAGE || !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) {
    throw new HttpError(422, 'That photo can’t be used. Try a JPEG, PNG or WebP under 4 MB.', 'bad-image');
  }
  return { image, mediaType: kind[0] };
}

// A photo sent twice (a retry, a double tap) is read and paid for once. A reading that takes longer than
// the app waits is never going to finish.
const CACHE_MS = 10 * 60 * 1000;
const STUCK_MS = 30 * 1000;
const CACHE_SIZE = 50;
const readings = new Map(); // photo hash -> { at, done, reading: Promise }

async function readOnce(services, photo, read) {
  const key = await sha256(photo.image);
  const hit = readings.get(key);
  if (hit && Date.now() - hit.at < (hit.done ? CACHE_MS : STUCK_MS)) return hit.reading;
  const entry = { at: Date.now(), done: false, reading: read() };
  readings.delete(key);
  readings.set(key, entry);
  if (readings.size > CACHE_SIZE) readings.delete(readings.keys().next().value);
  // Finished even if this visitor leaves: somebody else may be waiting for it.
  services.waitUntil(
    entry.reading.then(
      () => (entry.done = true),
      () => readings.get(key) === entry && readings.delete(key)
    )
  );
  return entry.reading;
}

// The app waits 30 s for an answer, and reading the photo may use 26 of them.
function inTime(promise, ms = 4000) {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('took too long')), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

const refused = (code, retryAfter) => Object.assign(new HttpError(429, LIMITS[code], code), { retryAfter });
const refusal = ({ message, code, retryAfter }) => [429, { error: message, code, retryAfter }];

async function identify({ request, ip, device, services }) {
  const { vars } = services;
  if (!identifyProvider(vars)) throw new HttpError(503, 'Scanning is switched off right now. You can still search for cards.', 'off');
  const tooFast = refused('too-fast', 60);
  // The device can call itself anything, so the address counts as well: also for a photo we've just read, which costs nothing.
  if (!(await services.limit('identify_ip', ip))) return refusal(tooFast);
  const body = await readJson(request, MAX_BODY);
  const photo = checkImage(body.image);
  const lang = body.lang === 'ja' ? 'ja' : 'en';
  const preferred = Array.isArray(body.candidates) ? body.candidates.filter((id) => typeof id === 'string' && id.length <= 60).slice(0, 5) : [];

  let reading;
  let read = false; // whether it was read for this request, so it counts as a scan
  try {
    reading = await readOnce(services, photo, async () => {
      if (!(await services.limit('identify', device || ip))) throw tooFast;
      const { ok, ticket, code, retryAfter } = await services.budget.reserve({ device, ip });
      if (!ok) throw refused(code, retryAfter);
      read = true;
      let usd;
      try {
        const result = await readCard({ ...photo, lang, vars });
        usd = result.usd;
        return result.reading;
      } catch (err) {
        usd = err.usd;
        throw err;
      } finally {
        services.waitUntil(services.budget.settle(ticket, { usd }));
      }
    });
  } catch (err) {
    if (err.retryAfter) return refusal(err);
    if (err instanceof ReaderError) {
      if (read) services.waitUntil(services.budget.note('unread'));
      throw new HttpError(502, 'We couldn’t read that photo. Please try again.', 'reader-failed');
    }
    throw err;
  }

  // The reading is paid for: if the catalogue is down or slow, the app can still search with it.
  const result = await inTime(matchReading(services, reading, preferred)).catch((err) => {
    console.error('matching failed', err);
    return { status: 'none', reason: 'catalogue', matches: [] };
  });
  if (read) services.waitUntil(services.budget.note(result.status));
  // Installed copies of the first version read these two names.
  const legacy = { is_pokemon_card: reading.isCard, set_total: reading.setTotal ? String(reading.setTotal) : '' };
  return [200, { ...result, reading: { ...reading, ...legacy } }];
}

export const routes = [{ method: 'POST', path: '/api/identify', handler: identify }];
