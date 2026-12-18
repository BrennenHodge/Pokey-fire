// Recognises Pokémon cards on the device. Runs as a module worker, started by src/scan/recognizer.web.js.
//   in:  {id, type: 'load'}  or  {id, type: 'identify', image: {data, width, height}} (RGBA bytes)
//   out: {id, result} or {id, error}, and {type: 'progress', value: 0..1} while loading
// The files are made by scripts/recognition. version.json lists them, with their sizes and versions, and the verdict thresholds.
// The app starts this file as worker.js?v=<version> (src/assetVersions.js), and the same version goes on every
// file it loads, so a page never runs a mix of an old and a new scanner after a deploy.
const v = new URL(import.meta.url).search;
// Loaded with the first message, so the page's messages are never missed while they download.
let ort;
let P;

const FORMAT = 1;
let loading = null;

async function download({ name: file, version, size }, onBytes) {
  // The version is the file's own, so only what has changed is downloaded again.
  const response = await fetch(new URL(`${file}?v=${version}`, import.meta.url));
  // A missing file comes back as the app's own page.
  if (!response.ok || /text\/html/.test(response.headers.get('content-type') || '')) throw new Error(`Could not load ${file}.`);
  const out = new Uint8Array(size);
  const reader = response.body.getReader();
  let at = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (at + value.length > size) throw new Error(`${file} is not the expected size.`);
    out.set(value, at);
    at += value.length;
    onBytes(value.length);
  }
  if (at !== size) throw new Error(`${file} is not the expected size.`);
  return out;
}

async function load() {
  [ort, P] = await Promise.all([import(`./ort.wasm.bundle.min.mjs${v}`), import(`./pipeline.js${v}`)]);
  const info = await (await fetch(new URL(`version.json${v}`, import.meta.url))).json();
  if (info.format !== FORMAT) throw new Error('The scanner files are from a different version.');
  const { files } = info;
  const total = Object.values(files).reduce((sum, f) => sum + f.size, 0);
  let got = 0;
  const get = (key) => download(files[key], (n) => {
    got += n;
    postMessage({ type: 'progress', value: Math.min(0.95, (got / total) * 0.95) });
  });
  const keys = Object.keys(files);
  const data = Object.fromEntries(await Promise.all(keys.map(async (key) => [key, await get(key)])));

  ort.env.wasm.wasmBinary = data.runtime.buffer;
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = 'error';
  const start = (bytes) => ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  const corners = await start(data.corners);
  const embed = await start(data.embed);
  const text = await start(data.text);
  // The runtime is running now: let go of its 15 MB download, which phones are short of.
  ort.env.wasm.wasmBinary = undefined;
  const index = P.buildIndex(data.vectors.buffer, info.dim, JSON.parse(new TextDecoder().decode(data.cards)));
  const wording = new Int8Array(data.wording.buffer);
  if (wording.length !== index.ids.length * info.textDim) throw new Error('The card index is damaged.');
  const engine = { info, corners, embed, text, index, wording };
  // The first run of each model is slow; get it out of the way.
  const blank = { data: new Uint8ClampedArray(120 * 168 * 4).fill(90), width: 120, height: 168 };
  await identify(engine, blank, true);
  postMessage({ type: 'progress', value: 1 });
  return engine;
}

const run = (session, input, w, h) => session.run({ image: new ort.Tensor('float32', input, [1, 3, h, w]) });

async function identify(engine, image, warmUp = false) {
  const t0 = performance.now();
  const { info, index } = engine;
  const { corner, card, text, margin, thresholds } = info;
  const levels = P.pyramid(image);

  const m = P.wholeMatrix(levels[0], corner.w, corner.h);
  const found = await run(engine.corners, P.wholeInput(levels, m, corner.w, corner.h), corner.w, corner.h);
  const quad = P.quadInPicture(found.corners.data, m, corner.w, corner.h);
  const w = levels[0].w;
  const h = levels[0].h;
  // No card outline? Assume the app's own framing: the card with a tenth added all round.
  const framed = [[w / 12, h / 12], [(w * 11) / 12, h / 12], [(w * 11) / 12, (h * 11) / 12], [w / 12, (h * 11) / 12]];

  const look = async (q) => {
    const { vector } = await run(engine.embed, P.sample(levels, P.cardMatrix(q, card.w, card.h, margin), card.w, card.h), card.w, card.h);
    return { quad: q, ...P.rank(index, P.scores(index, vector.data)) };
  };
  const first = P.isCardShaped(quad) ? quad : framed;
  let best = await look(first);
  if (best.score < thresholds.retry && !warmUp) {
    for (const q of [P.flip(first), ...(first === quad ? [framed] : [])]) {
      const again = await look(q);
      if (again.score > best.score) best = again;
      if (best.score >= thresholds.retry) break;
    }
  }

  let status = best.score < thresholds.none ? 'none' : 'check';
  let reason = status === 'none' ? 'unknown' : best.alone ? 'unclear' : 'reprint';
  let english = false;
  if (status === 'check' || warmUp) {
    const rows = text.rows.reduce((n, [a, b]) => n + b - a, 0);
    const read = await run(engine.text, P.textStrips(levels, best.quad, text, margin), text.w, rows);
    english = read.english.data[0] >= thresholds.english;
    if (P.isClear(best, thresholds)) {
      english &&= P.similarity(engine.wording, best.best, read.wording.data) >= thresholds.wording;
      status = english ? 'sure' : 'check';
      reason = english ? null : 'language';
    }
  }
  return {
    status,
    reason,
    english,
    best: status === 'none' ? null : best.candidates[0],
    candidates: status === 'none' ? [] : best.candidates,
    ms: Math.round(performance.now() - t0),
  };
}

// One at a time: the models can't run two pictures at once.
let queue = Promise.resolve();
self.onmessage = ({ data: { id, type, image } }) => {
  loading ??= load();
  queue = queue.then(async () => {
    try {
      const engine = await loading;
      postMessage({ id, result: type === 'identify' ? await identify(engine, image) : null });
    } catch (e) {
      postMessage({ id, error: String(e?.message || e) });
    }
  });
};
