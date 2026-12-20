// On-device card recognition in the phone apps: the web's scanner (public/scan: engine.js and pipeline.js, built into the
// app) run by ONNX Runtime for React Native. The models and card index (about 9 MB) are downloaded from our site once and
// kept on the phone, so scanning works offline; when the site has newer ones, only the files that changed are fetched again.
// load() and identify() reject when anything goes wrong; the caller then sends the photo to the server instead.
// Expo Go has no ONNX Runtime, so there every scan goes to the server.
import { Directory, File, Paths } from 'expo-file-system';
import { decode } from 'jpeg-js';
import { NativeModules } from 'react-native';
import { SITE_URL } from '../api';
import { createEngine, FORMAT, identify } from '../../public/scan/engine';
import * as P from '../../public/scan/pipeline';

// What the phone needs from version.json's list: everything but the browser's runtime.
const NEEDED = ['corners', 'embed', 'text', 'vectors', 'wording', 'cards'];
const INFO_MS = 8000;
const IDENTIFY_MS = 10000;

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

async function readInfo(file) {
  try {
    return file.exists ? JSON.parse(await file.text()) : null;
  } catch {
    return null;
  }
}

async function latestInfo() {
  try {
    const response = await within(fetch(`${SITE_URL}/scan/version.json?t=${Date.now()}`), INFO_MS, 'No answer.');
    return response.ok ? await response.json() : null;
  } catch {
    return null; // offline: what's on the phone will do
  }
}

const complete = (info) => NEEDED.every((key) => {
  const file = fileFor(key, info.files[key]);
  return file.exists && file.size === info.files[key].size;
});

/** The scanner's files on the phone, fetching what's missing or out of date. Resolves to the version.json they go with. */
async function getFiles(onProgress) {
  folder().create({ intermediates: true, idempotent: true });
  const here = await readInfo(saved('version.json'));
  const latest = await latestInfo();
  const usable = (info) => info?.format === FORMAT && NEEDED.every((key) => info.files?.[key]);
  const usableHere = usable(here) && complete(here) ? here : null;
  if (!usable(latest)) {
    if (usableHere) return usableHere;
    throw new Error('Card recognition needs a connection the first time.');
  }
  try {
    const missing = NEEDED.filter((key) => {
      const file = fileFor(key, latest.files[key]);
      return !(file.exists && file.size === latest.files[key].size);
    });
    const total = missing.reduce((sum, key) => sum + latest.files[key].size, 0);
    let got = 0;
    for (const key of missing) {
      const { name, version, size } = latest.files[key];
      const file = fileFor(key, latest.files[key]);
      if (file.exists) file.delete();
      await File.downloadFileAsync(`${SITE_URL}/scan/${name}?v=${version}`, file);
      if (!file.exists || file.size !== size) {
        if (file.exists) file.delete();
        throw new Error(`Could not load ${name}.`);
      }
      got += size;
      onProgress(Math.min(0.9, (got / total) * 0.9));
    }
    const info = saved('version.json');
    if (info.exists) info.delete();
    info.create();
    info.write(JSON.stringify(latest));
  } catch (e) {
    // Yesterday's files still recognise cards.
    if (usableHere) return usableHere;
    throw e;
  }
  // Clear away files no version needs any more.
  const keep = new Set(['version.json', ...NEEDED.map((key) => fileFor(key, latest.files[key]).name)]);
  for (const item of folder().list()) if (!keep.has(item.name)) item.delete();
  return latest;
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

async function start(onProgress) {
  const info = await getFiles(onProgress);
  const ort = await runtime();
  const files = {};
  for (const key of NEEDED.filter((k) => k !== 'cards')) files[key] = await fileFor(key, info.files[key]).bytes();
  const cards = JSON.parse(await fileFor('cards', info.files.cards).text());
  return createEngine({ ort, P, info, files, cards });
}

function toBytes(base64) {
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

/** A photo (a data URL, bare base64 JPEG, or a file address) as RGBA pixels. */
async function pixels(source) {
  if (source && typeof source === 'object' && source.data) return source;
  const text = String(source);
  const bytes = /^(file|content):/.test(text) ? await new File(text).bytes() : toBytes(text.replace(/^data:[^,]*,/, ''));
  const { data, width, height } = decode(bytes, { useTArray: true, formatAsRGBA: true });
  if (!width || !height) throw new Error('That picture could not be read.');
  return { data, width, height };
}

function stop() {
  const was = engine;
  engine = null;
  loading = null;
  for (const session of was ? [was.corners, was.embed, was.text] : []) session.release?.().catch?.(() => {});
}

export const recognizer = {
  // Missing from Expo Go and from any build made before ONNX Runtime was added.
  supported: Boolean(NativeModules.Onnxruntime),

  get ready() {
    return Boolean(engine);
  },

  /** Gets the files (about 9 MB the first time) and starts the models. Safe to call repeatedly. onProgress gets 0..1. */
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

  /** Stops, and lets go of the memory. The files stay on the phone. */
  unload: stop,

  /** Recognises the card in a photo; resolves as recognizer.web.js describes. */
  async identify(source) {
    await recognizer.load();
    const t0 = Date.now();
    // One at a time: the models can't run two pictures at once.
    const turn = queue.then(async () => {
      const image = await pixels(source);
      return within(identify(engine, image), IDENTIFY_MS, 'Card recognition took too long.');
    });
    queue = turn.catch(() => {});
    const result = await turn;
    return { ...result, ms: Date.now() - t0 };
  },
};

export default recognizer;
