// Poke Fire service worker: opens the app offline or on a weak connection.
//  - The app page: the saved copy at once, and the latest saved in the background for next time (the app then
//    offers to reload). Other pages (/p/...): network, or offline.html. Navigation preload starts both requests early.
//  - /_expo, /assets, /icons: cache first (their names change when their contents do).
//  - /data and /scan: the saved copy at once, checked for a newer one in the background unless its address has
//    a version (?v=). Saved on first use, except the English card list, which search needs offline.
//  - Card pictures: cache first, the 1500 most recently seen. Not TCGplayer's: its server doesn't let a worker read them.
//  - /legal: the latest, or offline the saved copy. The same for card details, the only part of /api that's saved.
// A new name throws a cache away when this worker takes over. The page moved to v6 to be saved with its headers.
const SHELL = 'shell-v6';
const STATIC = 'static-v5';
// These outlive VERSION: clearing them would mean downloading megabytes again.
const IMAGES = 'card-images-v4';
const DATA = 'data-v1';
const CARDS = 'cards-v1';
const KEEP = [SHELL, STATIC, IMAGES, DATA, CARDS];

const MAX_IMAGES = 1500;
const MAX_CARDS = 500;
const LEGAL = ['/legal/privacy.html', '/legal/terms.html', '/legal/about.html', '/legal/legal.css'];
const CATALOGUE = '/data/catalogue-en.json';
// The scanner no longer uses these on the web. They're megabytes, so they don't stay.
const RETIRED = ['corners.onnx', 'embed.onnx', 'text.onnx', 'vectors.bin', 'wording.bin'].map((name) => `/scan/${name}`);

// ---- The app page and its scripts ----

const appFiles = (html) => [...html.matchAll(/(?:src|href)="(\/(?:_expo|assets)\/[^"]+)"/g)].map((m) => m[1]);
const appScripts = (html) => appFiles(html).filter((f) => f.endsWith('.js'));

const isPage = (response) => (response.headers.get('content-type') || '').includes('text/html');

/** Fetches a file. The site used to answer with a page in place of one that's missing, and the browser may have kept that. */
async function fetchFile(file) {
  let response = await fetch(file);
  if (isPage(response)) response = await fetch(file, { cache: 'reload' });
  return isPage(response) ? Response.error() : response;
}

async function saveStatic(path) {
  const cache = await caches.open(STATIC);
  const saved = await cache.match(path);
  if (saved) return saved;
  const response = await fetchFile(path);
  if (!response.ok) throw new Error(`Missing ${path}`);
  await cache.put(path, response.clone());
  return response;
}

/** Saves everything the page needs to run offline. Returns the list: its own files plus the parts loaded later. */
async function saveFiles(html) {
  const files = new Set(appFiles(html));
  for (const script of appScripts(html)) {
    const code = await (await saveStatic(script)).clone().text();
    for (const [part] of code.matchAll(/\/_expo\/static\/[\w./-]+\.(?:js|css)/g)) files.add(part);
  }
  // Without a script the app won't run; without a font it just looks plain.
  await Promise.all([...files].map((file) => (file.endsWith('.js') ? saveStatic(file) : saveStatic(file).catch(() => {}))));
  return files;
}

// The page's security headers go with it: the copy served from here is the one the browser enforces.
const PAGE_HEADERS = ['content-security-policy', 'content-security-policy-report-only', 'referrer-policy', 'permissions-policy', 'x-content-type-options'];

const pageResponse = (html, from) => {
  const headers = new Headers({ 'Content-Type': 'text/html; charset=utf-8' });
  for (const name of PAGE_HEADERS) if (from?.get(name)) headers.set(name, from.get(name));
  return new Response(html, { headers });
};

/** Makes this the page that opens, once all its files are saved. Keeps the last version's files for tabs still running it. */
async function adopt(html, headers) {
  const shell = await caches.open(SHELL);
  const before = await (await shell.match('/'))?.text();
  if (before === html) return;
  const sameFiles = before && appFiles(before).join() === appFiles(html).join();
  const keep = sameFiles ? null : await saveFiles(html);
  if (keep && before) for (const file of await saveFiles(before).catch(() => appFiles(before))) keep.add(file);
  await shell.put('/', pageResponse(html, headers));
  if (!keep) return;
  const cache = await caches.open(STATIC);
  for (const request of await cache.keys()) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/_expo/') && !keep.has(pathname)) await cache.delete(request);
  }
}

const adoptPage = async (response) => response.ok && adopt(await response.text(), response.headers);

async function install() {
  const shell = await caches.open(SHELL);
  await shell.addAll(['/manifest.json', '/icons/icon-192.png']);
  // Cloudflare redirects /offline.html to /offline, and browsers refuse a redirected response for a page, so store a plain copy.
  const offline = await fetch('/offline.html', { cache: 'no-cache' });
  if (offline.ok) await shell.put('/offline.html', pageResponse(await offline.text(), offline.headers));
  await adoptPage(await fetch('/', { cache: 'no-cache' }));
  await Promise.all(LEGAL.map((path) => shell.add(path).catch(() => {})));
}

/** The page from the network, started by navigation preload where the browser has it. */
const fromNetwork = async (event) => (await event.preloadResponse) || fetch(event.request);

// Waiting for the network on every open would make a weak connection feel like a slow app. The saved page is
// always complete (adopt saves its scripts first), and a newer one is saved for next time.
async function openApp(event) {
  const network = fromNetwork(event);
  event.waitUntil(network.then((response) => adoptPage(response.clone())).catch(() => {}));
  return (await caches.match('/', { cacheName: SHELL })) || network.catch(offlinePage);
}

const offlinePage = async () => (await caches.match('/offline.html')) || Response.error();

/** Tells an open app when a newer version is out, after downloading it. */
async function checkVersion(client, running) {
  const page = await fetch('/', { cache: 'no-cache' });
  if (!page.ok) return;
  const html = await page.text();
  const latest = appScripts(html);
  if (!latest.length || latest.join() === running.join()) return;
  await adopt(html, page.headers);
  client.postMessage({ type: 'NEW_VERSION' });
}

// ---- Everything else ----

// Pictures and files already used since this worker woke up.
const seen = new Set();

async function cardImage(event) {
  const cache = await caches.open(IMAGES);
  const saved = await cache.match(event.request);
  if (saved) {
    // Saving it again moves it to the end of the line, so the pictures dropped first are the ones not seen for longest.
    if (!seen.has(event.request.url)) {
      seen.add(event.request.url);
      event.waitUntil(cache.put(event.request, saved.clone()));
    }
    return saved;
  }
  // Asked for in a readable form: the share picture is drawn on a canvas, which refuses images fetched the plain way.
  const response = await fetch(new Request(event.request.url, { mode: 'cors', credentials: 'omit' }));
  if (response.ok) {
    seen.add(event.request.url);
    const copy = response.clone();
    event.waitUntil(cache.put(event.request, copy).then(() => trim(cache, MAX_IMAGES)));
  }
  return response;
}

/** Drops the oldest entries past `max`. Listing them is slow, so this only looks one time in 25. */
async function trim(cache, max) {
  if (Math.random() > 0.04) return;
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((k) => cache.delete(k)));
}

/** Fetches a file into the cache, unless the server says the copy we have is current. */
async function download(event, cache, saved) {
  const { url } = event.request;
  const etag = saved?.headers.get('etag');
  const response = await fetch(url, etag ? { headers: { 'If-None-Match': etag }, cache: 'no-store' } : {});
  if (response.ok && !isPage(response)) {
    const copy = response.clone();
    event.waitUntil(cache.put(url, copy).then(() => dropOtherVersions(cache, url)));
  }
  return response;
}

// file.json?v=2 replaces file.json?v=1.
async function dropOtherVersions(cache, url) {
  const { pathname } = new URL(url);
  for (const key of await cache.keys()) {
    if (key.url !== url && new URL(key.url).pathname === pathname) await cache.delete(key);
  }
}

async function dataFile(event) {
  const { url } = event.request;
  const cache = await caches.open(DATA);
  const saved = await cache.match(url);
  if (!saved) return download(event, cache);
  if (!seen.has(url) && !new URL(url).searchParams.has('v')) {
    seen.add(url);
    event.waitUntil(download(event, cache, saved).catch(() => {}));
  }
  return saved;
}

// Under the same address the app asks for (src/catalogue.js): the list's version is in /data/versions.json.
async function saveCatalogue() {
  if (self.navigator?.connection?.saveData) return;
  const versions = await fetch('/data/versions.json', { cache: 'no-cache' })
    .then((r) => r.json())
    .catch(() => ({}));
  const url = new URL(`${CATALOGUE}?v=${versions.en ?? ''}`, self.location).href;
  const cache = await caches.open(DATA);
  if (await cache.match(url)) return;
  const response = await fetch(url);
  if (response.ok && !isPage(response)) {
    await cache.put(url, response);
    await dropOtherVersions(cache, url);
  }
}

/** A page other than the app. Offline: the saved copy of a legal page, or a page that says so. */
async function otherPage(event) {
  const { request } = event;
  try {
    return await fromNetwork(event);
  } catch {
    const path = new URL(request.url).pathname.replace(/(\.html)?$/, '.html');
    const saved = LEGAL.includes(path) && (await caches.match(path, { cacheName: SHELL }));
    // A plain copy, for the same reason as offline.html.
    return saved ? pageResponse(await saved.text(), saved.headers) : offlinePage();
  }
}

/** The latest, saved for when there is no connection. */
async function latest(event, name) {
  const cache = await caches.open(name);
  try {
    const response = await fetch(event.request);
    if (response.ok) {
      const copy = response.clone();
      event.waitUntil(cache.put(event.request.url, copy).then(() => trim(cache, MAX_CARDS)));
    }
    return response;
  } catch (err) {
    const saved = await cache.match(event.request.url);
    if (saved) return saved;
    throw err;
  }
}

async function staticFile({ request }) {
  const cache = await caches.open(STATIC);
  const saved = await cache.match(request.url);
  if (saved) return saved;
  const response = await fetchFile(request);
  if (response.ok) await cache.put(request.url, response.clone());
  return response;
}

// ---- Events ----

self.addEventListener('install', (event) => event.waitUntil(install()));

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      caches.keys().then((keys) => Promise.all(keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k)))),
      caches.open(DATA).then((cache) => Promise.all(RETIRED.map((path) => cache.delete(path, { ignoreSearch: true })))),
      // Starts fetching a page while this worker wakes up.
      self.registration?.navigationPreload?.enable().catch(() => {}),
    ]).then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data?.type === 'CHECK_VERSION') event.waitUntil(Promise.allSettled([checkVersion(event.source, event.data.running), saveCatalogue()]));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const { origin, hostname, pathname } = new URL(request.url);

  if (hostname === 'assets.tcgdex.net') return event.respondWith(cardImage(event));
  if (origin !== self.location.origin) return;

  if (request.mode === 'navigate') event.respondWith(pathname === '/' ? openApp(event) : otherPage(event));
  else if (/^\/api\/cards\/[^/]+$/.test(pathname)) event.respondWith(latest(event, CARDS));
  else if (LEGAL.includes(pathname)) event.respondWith(latest(event, SHELL));
  else if (/^\/(data|scan)\//.test(pathname) && !request.headers.has('range')) event.respondWith(dataFile(event));
  else if (/^\/(_expo|assets|icons)\//.test(pathname)) event.respondWith(staticFile(event));
});
