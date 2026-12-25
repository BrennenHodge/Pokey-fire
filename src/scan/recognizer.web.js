// On-device card recognition: finding every card the camera sees, and telling which they are. The work happens in a web worker (public/scan/worker.js), so the camera never stutters.
// Everything here rejects when anything goes wrong; the caller then sends a photo to the server instead.

import versions from '../assetVersions';

// The version makes every deploy a new address: nobody runs yesterday's scanner from a cache.
const WORKER_URL = `/scan/worker.js?v=${versions.scan}`;
const MAX_SIDE = 1280; // plenty for one card, and keeps memory down on uploads straight from a phone's gallery
const MAX_PHOTO = 2400; // a photo may have a whole page of cards in it
const IDENTIFY_MS = 10000;
const LOAD_MS = 45000; // with nothing more of the download arriving

// A tiny WebAssembly module with one SIMD instruction: the models need a browser that accepts it.
const SIMD = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

function isSupported() {
  try {
    return typeof Worker === 'function' && typeof WebAssembly === 'object' && WebAssembly.validate(SIMD);
  } catch {
    return false;
  }
}

let worker = null;
let loading = null;
let ready = false;
let nextId = 1;
const waiting = new Map();
const listeners = new Set();

function stop(message) {
  worker?.terminate();
  worker = null;
  loading = null;
  ready = false;
  for (const { reject } of waiting.values()) reject(new Error(message));
  waiting.clear();
}

function start() {
  worker = new Worker(WORKER_URL, { type: 'module' });
  worker.onerror = (e) => {
    e.preventDefault?.();
    stop('Card recognition stopped working.');
  };
  worker.onmessage = ({ data }) => {
    if (data.type === 'progress') {
      listeners.forEach((fn) => fn(data.value));
      for (const call of waiting.values()) call.renew();
      return;
    }
    const call = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error) call?.reject(new Error(data.error));
    else call?.resolve(data.result);
  };
}

function ask(message, transfer, ms) {
  if (!worker) start();
  const id = nextId++;
  return new Promise((resolve, reject) => {
    let timer;
    let since;
    const renew = () => {
      clearTimeout(timer);
      since = Date.now();
      timer = setTimeout(late, ms);
    };
    function late() {
      // A phone that was asleep hasn't given it the time.
      if (document.visibilityState === 'hidden' || Date.now() - since > ms + 2000) renew();
      // A worker that has stopped answering won't recover, so start over with a new one next time.
      else stop('Card recognition took too long.');
    }
    const done = (fn) => (value) => {
      clearTimeout(timer);
      fn(value);
    };
    renew();
    waiting.set(id, { renew, resolve: done(resolve), reject: done(reject) });
    worker.postMessage({ id, ...message }, transfer);
  });
}

async function decode(source) {
  if (typeof source !== 'string') return source;
  const img = new Image();
  img.src = /^(data|blob|https?):/.test(source) ? source : `data:image/jpeg;base64,${source}`;
  await img.decode();
  return img;
}

async function pixels(source, longest = MAX_SIDE) {
  const picture = await decode(source);
  const w = picture.naturalWidth || picture.width;
  const h = picture.naturalHeight || picture.height;
  if (!w || !h) throw new Error('That picture could not be read.');
  const k = Math.min(1, longest / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * k));
  canvas.height = Math.max(1, Math.round(h * k));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  canvas.width = 0; // Safari is slow to give a canvas's memory back by itself
  return { data, width, height, k };
}

/** Whether the worker can read a picture's pixels, which is quicker than doing it here. */
const readsThere = () => typeof OffscreenCanvas === 'function' && typeof createImageBitmap === 'function' && Boolean(new OffscreenCanvas(1, 1).getContext('2d'));
let there = null;

export const recognizer = {
  supported: isSupported(),
  /** How much it has to download before it works, in MB. */
  download: 16,

  get ready() {
    return ready;
  },

  /** Download and warm up the models. Safe to call repeatedly. onProgress gets 0..1. */
  async load({ onProgress } = {}) {
    if (!recognizer.supported) throw new Error('This browser can’t recognise cards itself.');
    if (onProgress) listeners.add(onProgress);
    try {
      loading ??= ask({ type: 'load' }, [], LOAD_MS).then(
        () => {
          ready = true;
        },
        (e) => {
          stop(e.message);
          throw e;
        },
      );
      await loading;
    } finally {
      listeners.delete(onProgress);
    }
  },

  /** Stops, and lets go of the memory. */
  unload: () => stop('Card recognition was turned off.'),

  /**
   * Where the cards are in the camera's picture (a canvas): { cards: [{ quad, sure }], light: 0..255 }, in its pixels.
   * view: { x, y, w, h }, the part of it on the screen.
   */
  async look(canvas, view) {
    there ??= readsThere();
    const image = there ? await createImageBitmap(canvas) : canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    return ask({ type: 'look', image, view }, [there ? image : image.data.buffer], IDENTIFY_MS);
  },

  /** Which cards those are, in the picture look() was given last: for each quad, a verdict (see identify), quad, score, sharp and vector. */
  read: (quads) => ask({ type: 'read', quads }, [], IDENTIFY_MS),

  /** Every card in a photo (as for identify): [{ quad (in the photo's pixels), ...as read() }] */
  async readPhoto(source) {
    await recognizer.load();
    const { k, ...image } = await pixels(source, MAX_PHOTO);
    const cards = await ask({ type: 'photo', image }, [image.data.buffer], IDENTIFY_MS * 2);
    return cards.map((card) => ({ ...card, quad: card.quad.map(([x, y]) => [x / k, y / k]) }));
  },

  /**
   * Recognise the card in a cropped photo (canvas, ImageBitmap, image or data URL). Resolves with
   *   status      'sure' (it is this card), 'check' (probably one of the candidates) or 'none' (no idea)
   *   reason      null, or why it isn't sure: 'reprint' (an identical-looking card exists), 'language' (may not be
   *               in English), 'unclear' or 'unknown'
   *   english     whether it reads like an English card
   *   best        { cardId, score } or null;  candidates: up to five of them;  ms: time taken
   */
  async identify(source) {
    await recognizer.load();
    const t0 = performance.now();
    const { k: _k, ...image } = await pixels(source);
    const result = await ask({ type: 'identify', image }, [image.data.buffer], IDENTIFY_MS);
    return { ...result, ms: Math.round(performance.now() - t0) };
  },
};

export default recognizer;
