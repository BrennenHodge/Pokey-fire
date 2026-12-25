import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { deviceId } from './store/device';

// Where the Poke Fire server (./server) lives. Override with EXPO_PUBLIC_API_URL.
// The deployed web build is served by the same Worker as the API, so it uses its own
// origin; in local development the server runs on port 8797 of the dev machine, which
// is also what a phone running Expo Go on the same Wi-Fi needs.
function defaultApiUrl() {
  if (process.env.EXPO_PUBLIC_API_URL) return process.env.EXPO_PUBLIC_API_URL.replace(/\/$/, '');
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const { protocol, hostname, origin } = window.location;
    const local = hostname === 'localhost' || hostname === '127.0.0.1' || /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(hostname);
    return local ? `${protocol}//${hostname}:8797` : origin;
  }
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host || 'localhost'}:8797`;
}

export const API_URL = defaultApiUrl();

// Where shared portfolio links point: the site this page came from, or (in the Android
// and iOS apps) the hosted site, which is also the API server.
export const SITE_URL = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : API_URL;
export const portfolioUrl = (id) => `${SITE_URL}/p/${id}`;

/** status is the HTTP status, or 0 when the server was never reached. */
export class ApiError extends Error {
  constructor(message, { status = 0, code = null, retryAfter = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

const UNREACHABLE = 'Can’t reach Poke Fire right now.';
const offline = () => globalThis.navigator?.onLine === false;
const RETRY_AFTER_MS = 600;

function cancelled(signal) {
  return signal.reason ?? Object.assign(new Error('Cancelled.'), { name: 'AbortError' });
}

async function attempt(path, { method = 'GET', body, headers, timeout = 15000, signal, keepalive }) {
  if (signal?.aborted) throw cancelled(signal);
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeout);
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel);
  try {
    const res = await fetch(API_URL + path, {
      method,
      headers: { 'x-device': deviceId(), ...(body === undefined ? null : { 'content-type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
      keepalive,
    });
    const data = await res.json().catch((err) => {
      if (controller.signal.aborted) throw err;
      return null;
    });
    if (!res.ok) {
      const fallback = res.status >= 500 || !data ? UNREACHABLE : 'That didn’t work. Please try again.';
      const retryAfter = Number(data?.retryAfter ?? res.headers.get('retry-after')) || null;
      throw new ApiError(data?.error || fallback, { status: res.status, code: data?.code || null, retryAfter });
    }
    // A host without the API answers with the web page itself, which isn't JSON.
    if (!data) throw new ApiError(UNREACHABLE, { status: res.status, code: 'bad-response' });
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (signal?.aborted) throw cancelled(signal);
    if (timedOut) throw new ApiError('That took too long. Please try again.', { code: 'timeout' });
    if (offline()) throw new ApiError('You’re offline.', { code: 'offline' });
    throw new ApiError(UNREACHABLE, { code: 'unreachable' });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

const worthRetrying = (err) => err instanceof ApiError && (err.code === 'unreachable' || [502, 503, 504].includes(err.status));

async function request(path, options = {}) {
  try {
    return await attempt(path, options);
  } catch (err) {
    if ((options.method || 'GET') !== 'GET' || !worthRetrying(err)) throw err;
    await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
    return attempt(path, options);
  }
}

const post = (path, body, options) => request(path, { ...options, method: 'POST', body });
const bearer = (token) => (token ? { authorization: `Bearer ${token}` } : undefined);
const seg = encodeURIComponent;

// Every call takes an options object last; `signal` (an AbortSignal) cancels it.
export const api = {
  health: (options) => request('/api/health', options),
  config: (options) => request('/api/config', options),
  /** -> { results: [Brief], total } */
  search: (q, { lang, offset, ...options } = {}) =>
    request(`/api/search?q=${seg(q)}${lang ? `&lang=${seg(lang)}` : ''}${offset ? `&offset=${offset}` : ''}`, options),
  /** quick: without the illustrator, HP and types, which take most of the time */
  card: (id, { quick, ...options } = {}) => request(`/api/cards/${seg(id)}${quick ? '?quick=1' : ''}`, options).then((b) => b.card),
  /** Up to 100 card ids -> { prices: { [id]: { variants } }, missing: [id] } */
  prices: (ids, options) => post('/api/cards/prices', { ids }, options),
  /** -> { points: [[date, price]], source } */
  history: (id, variant, options) => request(`/api/cards/${seg(id)}/history${variant ? `?variant=${seg(variant)}` : ''}`, options),
  /** image is base64 JPEG (or a data URL) -> { status, reason, reading, matches } */
  identify: (image, { mediaType = 'image/jpeg', candidates, lang, ...options } = {}) =>
    post('/api/identify', { image, mediaType, candidates, lang }, { timeout: 30000, ...options }),
  // Sharing: `share` is { id, key } from an earlier save, to update the same link.
  savePortfolio: ({ name, items, poster, share }, options) => post('/api/portfolios', { name, items, poster, id: share?.id, key: share?.key }, options),
  portfolio: (id, options) => request(`/api/portfolios/${seg(id)}`, options).then((b) => b.portfolio),
  removePortfolio: ({ id, key }, options) => request(`/api/portfolios/${seg(id)}`, { ...options, method: 'DELETE', headers: { 'x-portfolio-key': key } }),
  reportPortfolio: (id, reason, options) => post(`/api/portfolios/${seg(id)}/report`, { reason }, options),
  // Accounts (see src/store/account.js). Each way in answers { session, user, vault: { vaultId, token } }.
  accountGoogle: (body, options) => post('/api/account/google', body, options),
  /** Sends a link and a code -> { request } */
  accountEmail: (email, options) => post('/api/account/email', { email }, { timeout: 20000, ...options }),
  accountLink: (link, options) => post('/api/account/email/link', { link }, options),
  /** With { link }, or { request, code } */
  accountVerify: (body, options) => post('/api/account/email/verify', body, options),
  account: (session, options) => request('/api/account', { ...options, headers: bearer(session) }),
  accountUsername: (session, username, options) => post('/api/account/username', { username }, { ...options, headers: bearer(session) }),
  accountVault: (session, options) => post('/api/account/vault', {}, { ...options, headers: bearer(session) }),
  accountSignOut: (session, options) => post('/api/account/signout', {}, { ...options, headers: bearer(session) }),
  accountDelete: (session, options) => request('/api/account', { ...options, method: 'DELETE', headers: bearer(session) }),
  // Backup (see src/store/backup.js).
  vaultCreate: (options) => post('/api/vault', {}, options),
  vaultSync: (token, body, options) => post('/api/vault/sync', body, { ...options, headers: bearer(token) }),
  vaultDelete: (token, options) => request('/api/vault', { ...options, method: 'DELETE', headers: bearer(token) }),
  /** step: 'register-options' | 'register' | 'login-options' | 'login' */
  vaultPasskey: (step, body, { token, ...options } = {}) => post(`/api/vault/passkey/${step}`, body, { ...options, headers: bearer(token) }),
};
