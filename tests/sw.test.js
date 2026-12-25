import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url));
const SITE = 'https://cards.test';
const absolute = (r) => new URL(typeof r === 'string' ? r : r.url, SITE).href;
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

/** The parts of the Cache API the worker uses. Like the real one, saving a key again moves it to the end. */
function fakeCaches(site) {
  const stores = new Map();
  const open = async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const map = stores.get(name);
    const cache = {
      match: async (r) => map.get(absolute(r))?.clone(),
      put: async (r, response) => {
        map.delete(absolute(r));
        map.set(absolute(r), new Response(await response.arrayBuffer(), { status: response.status, headers: response.headers }));
      },
      delete: async (r, { ignoreSearch } = {}) => {
        const gone = [...map.keys()].filter((url) => (ignoreSearch ? url.split('?')[0] : url) === absolute(r));
        gone.forEach((url) => map.delete(url));
        return gone.length > 0;
      },
      keys: async () => [...map.keys()].map((url) => ({ url })),
      add: async (path) => cache.put(path, await site.fetch(path)),
      addAll: async (paths) => {
        for (const p of paths) map.set(absolute(p), new Response('ok'));
      },
    };
    return cache;
  };
  return {
    stores,
    open,
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    match: async (r, { cacheName } = {}) => {
      for (const [name, map] of stores) if ((!cacheName || cacheName === name) && map.has(absolute(r))) return map.get(absolute(r)).clone();
      return undefined;
    },
  };
}

const page = (version) =>
  new Response(`<html><link rel="preload" href="/assets/icons.${version}.ttf"><script src="/_expo/static/js/web/App-${version}.js"></script></html>`, {
    headers: { 'content-type': 'text/html' },
  });

/** A small website: the app at one version, its scripts and a few files. */
function website() {
  const site = { version: 'a', online: true, delay: 0, calls: [], files: {} };
  site.fetch = vi.fn(async (input, options = {}) => {
    const url = new URL(absolute(input));
    site.calls.push(url.pathname);
    if (site.delay) await tick(site.delay);
    if (!site.online) throw new TypeError('Failed to fetch');
    if (site.files[url.pathname]) return site.files[url.pathname](options, url);
    if (url.pathname === '/' || url.pathname.startsWith('/p/')) return page(site.version);
    if (url.pathname === `/_expo/static/js/web/App-${site.version}.js`) return new Response(`load("/_expo/static/js/web/Card-${site.version}.js")`, { headers: { 'content-type': 'text/javascript' } });
    if (/^\/(_expo\/static\/js\/web\/Card|assets\/icons)/.test(url.pathname) && url.pathname.includes(site.version)) return new Response('x', { headers: { 'content-type': 'text/javascript' } });
    if (url.pathname === '/legal/privacy.html') return new Response('privacy page', { headers: { 'content-type': 'text/html' } });
    if (url.pathname === '/offline.html') return new Response('offline page', { headers: { 'content-type': 'text/html' } });
    if (url.hostname === 'assets.tcgdex.net') return new Response(`picture ${url.pathname}`);
    return page(site.version); // like Cloudflare, anything unknown gets the app page
  });
  return site;
}

function startWorker(site, caches) {
  const listeners = {};
  const self = {
    location: new URL(SITE),
    addEventListener: (type, fn) => {
      listeners[type] = fn;
    },
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn() },
  };
  vm.runInNewContext(String(read('public/sw.js')), { self, caches, fetch: site.fetch, URL, Response, Request, Headers, setTimeout, Math, console });
  const emit = async (type, fields = {}) => {
    const waits = [];
    let answer;
    listeners[type]({ ...fields, waitUntil: (p) => waits.push(p), respondWith: (p) => (answer = p) });
    const response = await answer;
    for (let i = 0; i < waits.length; i++) await waits[i];
    return response;
  };
  return {
    self,
    emit,
    /** The answer alone, without waiting for what the worker carries on doing after it. */
    answer: (request) => {
      let answer;
      listeners.fetch({ request, waitUntil: () => {}, respondWith: (p) => (answer = p) });
      return answer;
    },
    get: (path, { mode = 'cors', method = 'GET' } = {}) => {
      const url = absolute(path);
      return emit('fetch', { request: { url, mode, method, headers: new Headers() } });
    },
    visit: (path) => emit('fetch', { request: { url: absolute(path), mode: 'navigate', method: 'GET', headers: new Headers() } }),
  };
}

let site;
let caches;
let worker;
const cached = (name) => [...(caches.stores.get(name)?.keys() || [])].map((u) => u.replace(SITE, ''));

beforeEach(async () => {
  site = website();
  caches = fakeCaches(site);
  worker = startWorker(site, caches);
  await worker.emit('install');
});

describe('installing', () => {
  it('saves the page, its script, the parts loaded later and the icon font', () => {
    expect(cached('shell-v6')).toContain('/');
    expect(cached('static-v5').sort()).toEqual(['/_expo/static/js/web/App-a.js', '/_expo/static/js/web/Card-a.js', '/assets/icons.a.ttf']);
  });

  it('waits to be told before taking over', async () => {
    expect(worker.self.skipWaiting).not.toHaveBeenCalled();
    await worker.emit('message', { data: { type: 'SKIP_WAITING' } });
    expect(worker.self.skipWaiting).toHaveBeenCalledOnce();
  });

  it('clears old caches but keeps card pictures and data', async () => {
    for (const name of ['shell-v4', 'static-v4', 'card-images-v4', 'data-v1']) await caches.open(name);
    await worker.emit('activate');
    expect([...caches.stores.keys()].sort()).toEqual(['card-images-v4', 'data-v1', 'shell-v6', 'static-v5']);
  });

  it('lets go of the old scanner’s files, and nothing else', async () => {
    const data = await caches.open('data-v1');
    for (const file of ['/scan/embed.onnx?v=1', '/scan/vectors.bin?v=1', '/scan/read.onnx?v=1', '/data/catalogue-en.json']) await data.put(file, new Response('x'));
    await worker.emit('activate');
    expect(cached('data-v1')).toEqual(['/scan/read.onnx?v=1', '/data/catalogue-en.json']);
  });
});

describe('opening the app', () => {
  it('opens the saved app at once, and saves a new version for next time', async () => {
    site.version = 'b';
    expect(await (await worker.visit('/?tab=search')).text()).toContain('App-a.js');
    expect(await (await worker.visit('/')).text()).toContain('App-b.js');
    site.online = false;
    expect(await (await worker.visit('/')).text()).toContain('App-b.js');
    expect(cached('static-v5')).toContain('/_expo/static/js/web/Card-b.js');
  });

  it('uses the network when nothing is saved yet', async () => {
    await caches.delete('shell-v6');
    site.version = 'b';
    expect(await (await worker.visit('/')).text()).toContain('App-b.js');
  });

  it('uses the page navigation preload already fetched', async () => {
    await caches.delete('shell-v6');
    const preloaded = new Response('<html>preloaded</html>', { headers: { 'content-type': 'text/html' } });
    const response = await worker.emit('fetch', { request: { url: absolute('/'), mode: 'navigate', method: 'GET', headers: new Headers() }, preloadResponse: Promise.resolve(preloaded) });
    expect(await response.text()).toBe('<html>preloaded</html>');
    expect(site.calls).not.toContain('/?');
  });

  it('keeps the page’s security headers with the saved copy', async () => {
    site.version = 'b';
    site.files['/'] = () => new Response(page('b').body, { headers: { 'content-type': 'text/html', 'content-security-policy': "frame-ancestors 'none'" } });
    await worker.visit('/');
    expect((await worker.visit('/')).headers.get('content-security-policy')).toBe("frame-ancestors 'none'");
  });

  it('saves a changed page even when its scripts are the same', async () => {
    site.files['/'] = () => new Response('<html><b>new words</b><script src="/_expo/static/js/web/App-a.js"></script></html>', { headers: { 'content-type': 'text/html' } });
    await worker.visit('/');
    expect(await (await worker.visit('/')).text()).toContain('new words');
  });

  it('keeps the previous version’s scripts for pages still running it, and drops older ones', async () => {
    for (const v of ['b', 'c']) {
      site.version = v;
      await worker.visit('/');
    }
    const scripts = cached('static-v5').filter((f) => f.startsWith('/_expo/'));
    expect(scripts.some((f) => f.includes('-a.'))).toBe(false);
    expect(scripts.filter((f) => f.includes('-b.')).length).toBe(2);
    expect(scripts.filter((f) => f.includes('-c.')).length).toBe(2);
  });

  it('never waits for a slow network when a page is saved', async () => {
    vi.useFakeTimers();
    try {
      worker = startWorker(site, caches);
      site.delay = 20000;
      site.version = 'b';
      const opening = worker.answer({ url: absolute('/'), mode: 'navigate', method: 'GET', headers: new Headers() });
      let answered = false;
      opening.then(() => (answered = true));
      await vi.advanceTimersByTimeAsync(10);
      expect(answered).toBe(true);
      await vi.advanceTimersByTimeAsync(60000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the old page when a new one’s scripts can’t be downloaded', async () => {
    site.version = 'b';
    site.files['/_expo/static/js/web/App-b.js'] = () => page('b'); // a missing script arrives as HTML
    await worker.visit('/');
    site.online = false;
    expect(await (await worker.visit('/')).text()).toContain('App-a.js');
  });

  it('gets a script again when the browser has kept a page in its place', async () => {
    site.version = 'b';
    const script = () => new Response('x', { headers: { 'content-type': 'text/javascript' } });
    site.files['/_expo/static/js/web/App-b.js'] = (options) => (options.cache === 'reload' ? script() : page('b'));
    expect(await (await worker.get('/_expo/static/js/web/App-b.js')).text()).toBe('x');
    await worker.visit('/');
    site.online = false;
    expect(await (await worker.visit('/')).text()).toContain('App-b.js');
  });

  it('never gives a page in place of a script', async () => {
    expect((await worker.get('/_expo/static/js/web/App-gone.js')).type).toBe('error');
    expect(cached('static-v5')).not.toContain('/_expo/static/js/web/App-gone.js');
  });

  it('never shows the app in place of a shared portfolio', async () => {
    site.version = 'b';
    expect(await (await worker.visit('/p/abcdefghij')).text()).toContain('App-b.js');
    expect(await (await (await caches.open('shell-v6')).match('/')).text()).toContain('App-a.js');
    site.online = false;
    expect(await (await worker.visit('/p/abcdefghij')).text()).toBe('offline page');
  });
});

describe('new versions', () => {
  const check = async (running) => {
    const source = { postMessage: vi.fn() };
    await worker.emit('message', { data: { type: 'CHECK_VERSION', running }, source });
    return source.postMessage;
  };

  it('tells an open app once the new version is downloaded', async () => {
    site.version = 'b';
    expect(await check(['/_expo/static/js/web/App-a.js'])).toHaveBeenCalledWith({ type: 'NEW_VERSION' });
    site.online = false;
    expect(await (await worker.visit('/')).text()).toContain('App-b.js');
  });

  it('says nothing when the app is current or the network is down', async () => {
    expect(await check(['/_expo/static/js/web/App-a.js'])).not.toHaveBeenCalled();
    site.online = false;
    expect(await check(['/_expo/static/js/web/App-old.js'])).not.toHaveBeenCalled();
  });
});

describe('other requests', () => {
  it('leaves the API alone', async () => {
    for (const path of ['/api/search?q=pikachu', '/api/cards/base1-4/history', '/api/config']) expect(await worker.get(path)).toBeUndefined();
    expect(await worker.get('/api/cards/base1-4', { method: 'POST' })).toBeUndefined();
  });

  it('shows card details from last time when offline, and only then', async () => {
    let price = 1;
    site.files['/api/cards/base1-4'] = () => Response.json({ price: price++ });
    expect(await (await worker.get('/api/cards/base1-4')).json()).toEqual({ price: 1 });
    expect(await (await worker.get('/api/cards/base1-4')).json()).toEqual({ price: 2 });
    site.online = false;
    expect(await (await worker.get('/api/cards/base1-4')).json()).toEqual({ price: 2 });
    await expect(worker.get('/api/cards/base1-5')).rejects.toThrow();
  });

  it('keeps the legal pages for reading offline', async () => {
    site.online = false;
    expect(await (await worker.get('/legal/privacy.html')).text()).toBe('privacy page');
  });

  it('opens a saved legal page by its address offline', async () => {
    site.online = false;
    for (const path of ['/legal/privacy.html', '/legal/privacy']) expect(await (await worker.visit(path)).text()).toBe('privacy page');
    expect(await (await worker.visit('/legal/other')).text()).toBe('offline page');
  });

  it('saves the card list once, so that search works offline from the start', async () => {
    let version = 'abc';
    site.files['/data/versions.json'] = () => Response.json({ en: version });
    site.files['/data/catalogue-en.json'] = (_options, url) => new Response(`cards ${url.search}`, { headers: { etag: 'x' } });
    const check = () => worker.emit('message', { data: { type: 'CHECK_VERSION', running: ['/_expo/static/js/web/App-a.js'] }, source: { postMessage: vi.fn() } });
    await check();
    await check();
    expect(site.calls.filter((p) => p === '/data/catalogue-en.json')).toHaveLength(1);
    version = 'def';
    await check();
    expect(cached('data-v1')).toEqual(['/data/catalogue-en.json?v=def']);
    site.online = false;
    expect(await (await worker.get('/data/catalogue-en.json?v=def')).text()).toBe('cards ?v=def');
  });

  it('serves data files from the saved copy and checks for a newer one behind it', async () => {
    let body = 'one';
    site.files['/data/catalogue-en.json'] = ({ headers }) =>
      headers?.['If-None-Match'] === `"${body}"` ? new Response(null, { status: 304 }) : new Response(body, { headers: { etag: `"${body}"` } });
    const get = async () => (await worker.get('/data/catalogue-en.json')).text();
    expect(await get()).toBe('one');
    body = 'two';
    expect(await get()).toBe('one');
    expect(await get()).toBe('two');
    worker = startWorker(site, caches); // woken up again later, nothing new
    expect(await get()).toBe('two');
    expect(await get()).toBe('two');
  });

  it('downloads a big scanner file once, and replaces it when its version changes', async () => {
    site.files['/scan/model.bin'] = (_options, url) => new Response(`model ${url.search}`, { headers: { etag: 'x' } });
    await worker.get('/scan/model.bin?v=1');
    site.online = false;
    expect(await (await worker.get('/scan/model.bin?v=1')).text()).toBe('model ?v=1');
    site.online = true;
    worker = startWorker(site, caches); // woken up again later, when the server has a new one
    await worker.get('/scan/model.bin?v=1');
    expect(site.calls.filter((p) => p === '/scan/model.bin')).toHaveLength(1);
    await worker.get('/scan/model.bin?v=2');
    expect(cached('data-v1')).toEqual(['/scan/model.bin?v=2']);
  });

  it('never saves the app page under another file’s name', async () => {
    await worker.get('/data/missing.json');
    await worker.get('/_expo/static/js/web/Missing.js');
    expect(cached('data-v1')).toEqual([]);
    expect(cached('static-v5')).not.toContain('/_expo/static/js/web/Missing.js');
  });

  it('keeps the card pictures seen most recently', async () => {
    const picture = (n) => `https://assets.tcgdex.net/en/${n}/low.webp`;
    const images = await caches.open('card-images-v4');
    for (let i = 0; i < 1500; i++) await images.put(picture(i), new Response('old'));
    await worker.get(picture(0));
    vi.spyOn(Math, 'random').mockReturnValue(0);
    await worker.get(picture('new'));
    vi.restoreAllMocks();
    const kept = cached('card-images-v4');
    expect(kept.length).toBe(1500);
    expect(kept).toContain(picture(0));
    expect(kept).not.toContain(picture(1));
    site.online = false;
    expect(await (await worker.get(picture('new'))).text()).toContain('picture');
  });
});

describe('index.html', () => {
  const html = String(read('public/index.html'));

  it('preloads the icon font under the name the build gives it', () => {
    const [, name, hash] = html.match(/href="\/assets\/(src\/[^"]*)\.([0-9a-f]{32})\.ttf"/);
    expect(hash).toBe(createHash('md5').update(read(`${name}.ttf`)).digest('hex'));
  });

  it('has what the shared portfolio page fills in, once each', () => {
    for (const part of ['</head>', '<title>', '<meta name="description" content="']) expect(html.split(part).length).toBe(2);
  });

  it('points at icons that exist', () => {
    const { icons, shortcuts, screenshots } = JSON.parse(read('public/manifest.json'));
    for (const { src } of [...icons, ...shortcuts.flatMap((s) => s.icons), ...screenshots]) expect(existsSync(new URL(`../public${src}`, import.meta.url))).toBe(true);
  });

  it('points at launch images that exist', () => {
    const images = [...html.matchAll(/rel="apple-touch-startup-image"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
    expect(images.length).toBeGreaterThan(20);
    for (const src of images) expect(existsSync(new URL(`../public${src}`, import.meta.url)), src).toBe(true);
  });
});
