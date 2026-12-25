// Recognises Pokémon cards on the device. Runs as a module worker, started by src/scan/recognizer.web.js.
//   in:  {id, type: 'load'}
//        {id, type: 'look', image, view}   where the cards are; it's kept, for:
//        {id, type: 'read', quads}         which cards those are
//        {id, type: 'photo', image}        every card in a photo
//        {id, type: 'identify', image}     the card in a picture of one card
//        image: {data, width, height} (RGBA bytes) or an ImageBitmap
//   out: {id, result} or {id, error}, and {type: 'progress', value: 0..1} while loading
// The files are made by scripts/recognition. version.json lists them, with their sizes and versions, and the verdict thresholds.
// Recognising a card is engine.js, which the phone apps use too.
// The app starts this file as worker.js?v=<version> (src/assetVersions.js), and the same version goes on every
// file it loads, so a page never runs a mix of an old and a new scanner after a deploy.
const v = new URL(import.meta.url).search;
// Loaded with the first message, so the page's messages are never missed while they download.
let ort;
let P;
let E;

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
  [ort, P, E] = await Promise.all([import(`./ort.wasm.bundle.min.mjs${v}`), import(`./pipeline.js${v}`), import(`./engine.js${v}`)]);
  const info = await (await fetch(new URL(`version.json${v}`, import.meta.url))).json();
  if (info.format !== E.FORMAT) throw new Error('The scanner files are from a different version.');
  // version.json lists files for older apps too.
  const files = Object.fromEntries(['runtime', ...E.FILES].map((key) => [key, info.files[key]]));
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
  const cards = JSON.parse(new TextDecoder().decode(data.cards));
  const engine = await E.createEngine({ ort, P, info, files: data, cards, options: { executionProviders: ['wasm'] } });
  // The runtime is running now: let go of its 15 MB download, which phones are short of.
  ort.env.wasm.wasmBinary = undefined;
  postMessage({ type: 'progress', value: 1 });
  return engine;
}

/** An ImageBitmap's pixels. Reading them here keeps the camera's own thread free. */
let canvas = null;
function pixels(image) {
  if (image.data) return image;
  canvas ??= new OffscreenCanvas(1, 1).getContext('2d', { alpha: false, willReadFrequently: true });
  const { width, height } = image;
  if (canvas.canvas.width !== width || canvas.canvas.height !== height) Object.assign(canvas.canvas, { width, height });
  canvas.drawImage(image, 0, 0);
  image.close();
  return canvas.getImageData(0, 0, width, height);
}

let looked = null; // the camera's latest picture
const answers = {
  load: () => null,
  look(engine, { image, view }) {
    looked = pixels(image);
    return E.findCards(engine, looked, view);
  },
  read: (engine, { quads }) => E.readCards(engine, looked, quads),
  photo: (engine, { image }) => E.readPhoto(engine, pixels(image)),
  identify: (engine, { image }) => E.identify(engine, pixels(image)),
};

// One at a time: the models can't run two pictures at once.
let queue = Promise.resolve();
self.onmessage = ({ data: { id, type, ...message } }) => {
  loading ??= load();
  queue = queue.then(async () => {
    try {
      const engine = await loading;
      postMessage({ id, result: await answers[type](engine, message) });
    } catch (e) {
      postMessage({ id, error: String(e?.message || e) });
    }
  });
};
