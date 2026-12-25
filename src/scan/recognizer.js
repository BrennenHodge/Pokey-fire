// On-device card recognition in the phone apps: the web's scanner (public/scan: engine.js and pipeline.js) run by ONNX
// Runtime for React Native. The models and the card index come with the app, so the first scan works at once and without a
// connection. When the site has newer ones (more cards), they're fetched in the background for the next time the app opens.
// Everything here rejects when anything goes wrong; the caller then sends a photo to the server instead.
// Expo Go has no ONNX Runtime, so there every scan goes to the server.
import { Asset } from 'expo-asset';
import { Directory, File, Paths } from 'expo-file-system';
import { NativeModules } from 'react-native';
import { SITE_URL } from '../api';
import { createEngine, FILES, findCards, FORMAT, identify, readCards, readPhoto } from '../../public/scan/engine';
import * as P from '../../public/scan/pipeline';
import { bundled } from './bundled';
import { frameOfDataUrl } from './nativePicture';

const INFO_MS = 8000;
const IDENTIFY_MS = 10000;
const THREADS = 4; // the fast cores of an ordinary phone

let engine = null;
let loading = null;
let queue = Promise.resolve();
const listeners = new Set();

const folder = () => new Directory(Paths.document, 'scan');
const saved = (name) => new File(folder(), name);
// The version is in the name, so a file that's there is the right one, and old ones can be cleared away.
const fileFor = (key, { version }) => saved(`${key}-${version}`);

function within(promise, ms, message) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => (timer = setTimeout(() => reject(new Error(message)), ms)))]).finally(() => clearTimeout(timer));
}

const usable = (info) => info?.format === FORMAT && Boolean(info.live) && FILES.every((key) => info.files?.[key]);
const newer = (info, than) => String(info.made) > String(than.made);
const isHere = (info, key) => {
  const file = fileFor(key, info.files[key]);
  return file.exists && file.size === info.files[key].size;
};

/** The newer files fetched from the site earlier, if they're all there. */
async function savedInfo() {
  try {
    const file = saved('version.json');
    const info = file.exists ? JSON.parse(await file.text()) : null;
    return usable(info) && newer(info, bundled.info) && FILES.every((key) => isHere(info, key)) ? info : null;
  } catch {
    return null;
  }
}

/** Fetches the site's files if they're newer than the ones in use. They're used from the next time the app opens. */
async function update(using) {
  const response = await within(fetch(`${SITE_URL}/scan/version.json?t=${Date.now()}`), INFO_MS, 'No answer.');
  const latest = response.ok ? await response.json() : null;
  if (!usable(latest) || !newer(latest, using)) return;
  folder().create({ intermediates: true, idempotent: true });
  // Only what isn't in the app or here already.
  for (const key of FILES) {
    if (isHere(latest, key)) continue;
    const { name, version, size } = latest.files[key];
    const file = fileFor(key, latest.files[key]);
    if (file.exists) file.delete();
    await File.downloadFileAsync(`${SITE_URL}/scan/${name}?v=${version}`, file);
    if (!file.exists || file.size !== size) {
      if (file.exists) file.delete();
      throw new Error(`Could not load ${name}.`);
    }
  }
  const info = saved('version.json');
  if (info.exists) info.delete();
  info.create();
  info.write(JSON.stringify(latest));
}

/** Clears away files nothing needs any more, such as those of older versions of the app. */
function tidy(using) {
  if (!folder().exists) return;
  const keep = using === bundled.info ? new Set() : new Set(['version.json', ...FILES.map((key) => fileFor(key, using.files[key]).name)]);
  for (const item of folder().list()) if (!keep.has(item.name)) item.delete();
}

async function builtIn(module) {
  const asset = Asset.fromModule(module);
  await asset.downloadAsync(); // on Android, copies it out of the app's package
  return new File(asset.localUri ?? asset.uri).bytes();
}

/**
 * ONNX Runtime, installed first. Its own code installs itself as it loads and throws there when that fails, and React
 * Native treats an error while loading a module as fatal: the app would close instead of sending the photo to the server.
 */
async function runtime() {
  if (typeof globalThis.OrtApi === 'undefined') {
    let installed = false;
    try {
      installed = NativeModules.Onnxruntime.install();
    } catch {
      // reported below
    }
    if (!installed || typeof globalThis.OrtApi === 'undefined') throw new Error('Card recognition could not start on this phone.');
  }
  return import('onnxruntime-react-native');
}

async function startWith(ort, info) {
  const files = {};
  let cards;
  if (info === bundled.info) {
    [files.find, files.read] = await Promise.all([builtIn(bundled.find), builtIn(bundled.read)]);
    cards = bundled.cards();
  } else {
    [files.find, files.read] = await Promise.all(['find', 'read'].map((key) => fileFor(key, info.files[key]).bytes()));
    cards = JSON.parse(await fileFor('cards', info.files.cards).text());
  }
  return createEngine({ ort, P, info, files, cards, options: { intraOpNumThreads: THREADS } });
}

async function start(onProgress) {
  const ort = await runtime();
  onProgress(0.2);
  let using = (await savedInfo()) ?? bundled.info;
  let made;
  try {
    made = await startWith(ort, using);
  } catch (e) {
    // The ones the app came with always work.
    if (using === bundled.info) throw e;
    using = bundled.info;
    made = await startWith(ort, using);
  }
  try {
    tidy(using);
  } catch {
    // next time
  }
  update(using).catch(() => {});
  return made;
}

function stop() {
  const was = engine;
  engine = null;
  loading = null;
  for (const session of was ? [was.find, was.read] : []) session.release?.().catch?.(() => {});
}

// One at a time: the models can't run two pictures at once.
function inTurn(task) {
  const turn = queue.then(task);
  queue = turn.catch(() => {});
  return turn;
}

let looked = null; // the camera's latest picture

export const recognizer = {
  // Missing from Expo Go and from any build made before ONNX Runtime was added.
  supported: Boolean(NativeModules.Onnxruntime),
  /** It comes with the app. */
  download: 0,

  get ready() {
    return Boolean(engine);
  },

  /** Starts the models. Safe to call repeatedly. onProgress gets 0..1. */
  async load({ onProgress } = {}) {
    if (!recognizer.supported) throw new Error('This app can’t recognise cards itself.');
    if (onProgress) listeners.add(onProgress);
    try {
      loading ??= start((value) => listeners.forEach((fn) => fn(value))).then(
        (made) => {
          engine = made;
          listeners.forEach((fn) => fn(1));
        },
        (e) => {
          loading = null;
          throw e;
        },
      );
      await loading;
    } finally {
      listeners.delete(onProgress);
    }
  },

  /** Stops, and lets go of the memory. */
  unload: stop,

  // The rest are as recognizer.web.js describes.

  /**
   * picture: a frame, as public/scan/engine.js wants it. It's read again by read(), so it has to stay until that's done:
   * the models read the camera's own memory, which is why neither of these gives up early.
   */
  look(picture, view) {
    looked = picture;
    return inTurn(() => findCards(engine, picture, view));
  },

  read: (quads) => inTurn(() => readCards(engine, looked, quads)),

  /** picture: a frame, as for look(). */
  async readPhoto(picture) {
    await recognizer.load();
    return within(inTurn(() => readPhoto(engine, picture)), IDENTIFY_MS * 2, 'Card recognition took too long.');
  },

  async identify(source) {
    await recognizer.load();
    const t0 = Date.now();
    const picture = await frameOfDataUrl(source);
    const result = await within(inTurn(() => identify(engine, picture)), IDENTIFY_MS, 'Card recognition took too long.');
    return { ...result, ms: Date.now() - t0 };
  },
};

export default recognizer;
