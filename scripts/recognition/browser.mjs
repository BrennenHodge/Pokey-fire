// Step 9. Try the shipped files in a real browser: load time, speed (also slowed down like a phone), memory, accuracy on
// the fake photos through the real worker, and agreement with Python.
//
//   node browser.mjs <work folder> <folder with node_modules/playwright> [number of photos]
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [work, playwrightDir, count = '600'] = process.argv.slice(2);
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { chromium } = createRequire(path.join(playwrightDir, 'x.js'))('playwright');
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.jpg': 'image/jpeg' };

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  const file = pathname.startsWith('/photos/') ? path.join(work, pathname) : pathname.startsWith('/src/') ? path.join(repo, pathname) : path.join(repo, 'public', pathname);
  if (pathname === '/' || pathname === '/favicon.ico') return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>test</title>');
  if (!fs.existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'max-age=3600' });
  return fs.createReadStream(file).pipe(res);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: 'msedge' });
const page = await (await browser.newContext()).newPage();
page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()));
page.on('pageerror', (e) => console.log('page error:', e.message));
await page.goto(base);

const photos = JSON.parse(fs.readFileSync(path.join(work, 'photos.json'), 'utf8'));
const english = photos.filter((p) => p.kind === 'hard' || p.kind === 'easy');
const others = photos.filter((p) => !english.includes(p));
const every = (list, n) => list.filter((_, i) => i % Math.max(1, Math.floor(list.length / n)) === 0).slice(0, n);
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const p90 = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.9)];

const load = await page.evaluate(async () => {
  const { recognizer } = await import('/src/scan/recognizer.web.js');
  window.recognizer = recognizer;
  const seen = [];
  const t = performance.now();
  await recognizer.load({ onProgress: (v) => seen.push(v) });
  return { ms: Math.round(performance.now() - t), steps: seen.length, last: seen.at(-1), supported: recognizer.supported };
});
console.log('load', load);

const identify = async (files) => page.evaluate(async (list) => {
  const out = [];
  for (const f of list) {
    const blob = await (await fetch(`/photos/${f}`)).blob();
    const url = await new Promise((done) => {
      const r = new FileReader();
      r.onload = () => done(r.result);
      r.readAsDataURL(blob);
    });
    out.push(await window.recognizer.identify(url));
  }
  return out;
}, files);

async function score(list, label) {
  const results = [];
  for (let i = 0; i < list.length; i += 50) results.push(...(await identify(list.slice(i, i + 50).map((p) => p.file))));
  const sure = list.map((p, i) => [p, results[i]]).filter(([, r]) => r.status === 'sure');
  const right = sure.filter(([p, r]) => r.best.cardId === p.id).length;
  const inFive = list.filter((p, i) => results[i].candidates.some((c) => c.cardId === p.id)).length;
  console.log(`${label}: ${list.length} photos, sure ${sure.length}, right when sure ${right}, in the five candidates ${inFive}, ms median ${median(results.map((r) => r.ms))} p90 ${p90(results.map((r) => r.ms))}`);
  return results;
}
await score(every(english.filter((p) => p.kind === 'hard'), Number(count)), 'hard English');
await score(every(english.filter((p) => p.kind === 'easy'), Math.round(Number(count) / 3)), 'easy English');
for (const kind of new Set(others.map((p) => p.kind))) await score(every(others.filter((p) => p.kind === kind), 60), kind);

// The same worker code on the page's own thread, where the browser can slow it down.
const client = await page.context().newCDPSession(page);
await page.goto(base);
await page.evaluate(async () => {
  const waiting = new Map();
  window.postMessage = (m) => waiting.get(m.id)?.(m);
  await import('/scan/worker.js');
  const receive = window.onmessage;
  window.onmessage = null;
  window.call = (m) => new Promise((done) => {
    waiting.set(m.id, done);
    receive({ data: m });
  });
  await window.call({ id: 1, type: 'load' });
});
const speed = every(english, 15).map((p) => p.file);
for (const rate of [1, 4, 6]) {
  await client.send('Emulation.setCPUThrottlingRate', { rate });
  const ms = await page.evaluate(async (files) => {
    const out = [];
    for (const f of files) {
      const img = await createImageBitmap(await (await fetch(`/photos/${f}`)).blob());
      const ctx = new OffscreenCanvas(img.width, img.height).getContext('2d');
      ctx.drawImage(img, 0, 0);
      const { data, width, height } = ctx.getImageData(0, 0, img.width, img.height);
      const r = await window.call({ id: 2, type: 'identify', image: { data, width, height } });
      if (r.error) throw new Error(r.error);
      out.push(r.result.ms);
    }
    return out;
  }, speed);
  console.log(`CPU slowed ${rate}x: median ${median(ms)} ms, p90 ${p90(ms)} ms`);
}
await client.send('Emulation.setCPUThrottlingRate', { rate: 1 });
const { usedSize } = await client.send('Runtime.getHeapUsage');
const wasm = await page.evaluate(async () => (await performance.measureUserAgentSpecificMemory?.().catch(() => null))?.bytes ?? null);
console.log(`JavaScript heap ${Math.round(usedSize / 1e6)} MB`, wasm ? `all memory ${Math.round(wasm / 1e6)} MB` : '');

// Agreement with Python: parity.py wrote each photo's corners and vector.
const parity = path.join(work, 'parity.json');
if (fs.existsSync(parity)) {
  const same = await page.evaluate(async (list) => {
    const ort = await import('/scan/ort.wasm.bundle.min.mjs');
    const p = await import('/scan/pipeline.js');
    const info = await (await fetch('/scan/version.json')).json();
    const open = async (n) => ort.InferenceSession.create(new Uint8Array(await (await fetch(`/scan/${n}`)).arrayBuffer()));
    const [corners, embed, text] = [await open('corners.onnx'), await open('embed.onnx'), await open('text.onnx')];
    const go = async (s, d, w, h) => s.run({ image: new ort.Tensor('float32', d, [1, 3, h, w]) });
    const out = [];
    for (const { file, vector, wording } of list) {
      const img = await createImageBitmap(await (await fetch(`/photos/${file}`)).blob());
      const ctx = new OffscreenCanvas(img.width, img.height).getContext('2d');
      ctx.drawImage(img, 0, 0);
      const levels = p.pyramid(ctx.getImageData(0, 0, img.width, img.height));
      const { corner: c, card, text: t, margin } = info;
      const m = p.wholeMatrix(levels[0], c.w, c.h);
      const quad = p.quadInPicture((await go(corners, p.wholeInput(levels, m, c.w, c.h), c.w, c.h)).corners.data, m, c.w, c.h);
      const v = (await go(embed, p.sample(levels, p.cardMatrix(quad, card.w, card.h, margin), card.w, card.h), card.w, card.h)).vector.data;
      const rows = t.rows.reduce((n, [a, b]) => n + b - a, 0);
      const e = (await go(text, p.textStrips(levels, quad, t, margin), t.w, rows)).wording.data;
      const dot = (x, y) => x.reduce((sum, value, i) => sum + value * y[i], 0);
      out.push([dot(v, vector), dot(e, wording)]);
    }
    return out;
  }, JSON.parse(fs.readFileSync(parity)));
  console.log(`agreement with Python on ${same.length} photos: lowest cosine, picture ${Math.min(...same.map((x) => x[0])).toFixed(4)}, wording ${Math.min(...same.map((x) => x[1])).toFixed(4)}`);
}
await browser.close();
server.close();
