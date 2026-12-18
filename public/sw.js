// Poke Fire service worker: opens the app offline or on a weak connection.
//  - The app page: network first, but after 2.5 s the saved copy. Other pages (/p/...): network, or offline.html.
//  - /_expo, /assets, /icons: cache first (their names change when their contents do).
//  - /data and /scan: the saved copy at once, checked for a newer one in the background unless its address has
//    a version (?v=). Saved on first use, except the English card list, which search needs offline.
//  - Card pictures: cache first, the 1500 most recently seen. Not TCGplayer's: its server doesn't let a worker read them.
//  - /legal: the latest, or offline the saved copy. The same for card details, the only part of /api that's saved.
const VERSION = 'v5';
const SHELL = `shell-${VERSION}`;
const STATIC = `static-${VERSION}`;
// These outlive VERSION: clearing them would mean downloading megabytes again.
const IMAGES = 'card-images-v4';
const DATA = 'data-v1';
const CARDS = 'cards-v1';
const KEEP = [SHELL, STATIC, IMAGES, DATA, CARDS];

const PAGE_TIMEOUT = 2500;
const MAX_IMAGES = 1500;
const MAX_CARDS = 500;
const LEGAL = ['/legal/privacy.html', '/legal/terms.html', '/legal/about.html', '/legal/legal.css'];
const CATALOGUE = '/data/catalogue-en.json';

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

const pageResponse = (html) => new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

/** Makes this the page that opens offline, once all its files are saved. Keeps the last version's files for tabs still running it. */
async function adopt(html) {
  const shell = await caches.open(SHELL);
  const before = await (await shell.match('/'))?.text();
  if (before && appFiles(before).join() === appFiles(html).join()) return;
  const keep = await saveFiles(html);
  if (before) for (const file of await saveFiles(before).catch(() => appFiles(before))) keep.add(file);
  await shell.put('/', pageResponse(html));
  const cache = await caches.open(STATIC);
  for (const request of await cache.keys()) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/_expo/') && !keep.has(pathname)) await cache.delete(request);
  }
}

async function install() {
  const shell = await caches.open(SHELL);
  await shell.addAll(['/manifest.json', '/icons/icon-192.png']);
  // Cloudflare redirects /offline.html to /offline, and browsers refuse a redirected response for a page, so store a plain copy.
  const offline = await fetch('/offline.html', { cache: 'no-cache' });
  if (offline.ok) await shell.put('/offline.html', pageResponse(await offline.text()));
  const page = await fetch('/', { cache: 'no-cache' });
  if (page.ok) await adopt(await page.text());
  await Promise.all(LEGAL.map((path) => shell.add(path).catch(() => {})));
}

async function openApp(event) {
  const network = fetch(event.request);
  event.waitUntil(
    network
      .then((response) => response.ok && response.clone().text().then(adopt))
      .catch(() => {}),
  );
  const slow = new Promise((resolve) => setTimeout(resolve, PAGE_TIMEOUT));
  const first = await Promise.race([network.catch(() => null), slow]);
  return first || (await caches.match('/', { cacheName: SHELL })) || network.catch(offlinePage);
}

const offlinePage = async () => (await caches.match('/offline.html')) || Response.error();

/** Tells an open app when a newer version is out, after downloading it. */
async function checkVersion(client, running) {
  const page = await fetch('/', { cache: 'no-cache' });
  if (!page.ok) return;
  const html = await page.text();
  const latest = appScripts(html);
  if (!latest.length || latest.join() === running.join()) return;
  await adopt(html);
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

async function saveCatalogue() {
  if (self.navigator?.connection?.saveData) return;
  const url = new URL(CATALOGUE, self.location).href;
  const cache = await caches.open(DATA);
  if (await cache.match(url)) return;
  const response = await fetch(url);
  if (response.ok && !isPage(response)) await cache.put(url, response);
}

/** A page other than the app. Offline: the saved copy of a legal page, or a page that says so. */
async function otherPage({ request }) {
  try {
    return await fetch(request);
  } catch {
    const path = new URL(request.url).pathname.replace(/(\.html)?$/, '.html');
    const saved = LEGAL.includes(path) && (await caches.match(path, { cacheName: SHELL }));
    // A plain copy, for the same reason as offline.html.
    return saved ? pageResponse(await saved.text()) : offlinePage();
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
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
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
