import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildIndex, cardsIn, finderView, flip, fromCamera, isCardShaped, place, quadHeight, quadWidth, toCamera, uprightSize, verdict } from '../public/scan/pipeline.js';

const SHIP = new URL('../public/scan/', import.meta.url);
const ship = (name) => new URL(name, SHIP);

const CARD = [[0, 0], [100, 0], [100, 140], [0, 140]];

describe('where things are in the camera’s picture', () => {
  it('finds the same place whichever way up the picture comes', () => {
    // The upright picture is 1080 x 1920; its top left corner is somewhere else in each.
    const corners = { 0: [0, 0], 90: [0, 1080], 180: [1080, 1920], 270: [1920, 0] };
    for (const turn of [0, 90, 180, 270]) {
      const frame = turn % 180 ? { width: 1920, height: 1080, turn } : { width: 1080, height: 1920, turn };
      expect(uprightSize(frame)).toEqual({ w: 1080, h: 1920 });
      expect(place(toCamera(frame), [0, 0])).toEqual(corners[turn]);
      const [x, y] = place(fromCamera(frame), place(toCamera(frame), [123, 456]));
      expect([x, y]).toEqual([123, 456]);
    }
  });

  it('looks at about as many pixels whatever the shape, without stretching', () => {
    for (const view of [{ x: 0, y: 0, w: 1080, h: 1920 }, { x: 40, y: 300, w: 1000, h: 1000 }, { x: 0, y: 0, w: 1920, h: 700 }]) {
      const look = finderView(view);
      expect([look.w % 32, look.h % 32]).toEqual([0, 0]);
      expect(look.w * look.h).toBeGreaterThan(90_000);
      expect(look.w * look.h).toBeLessThan(180_000);
      // All of the view is in it.
      expect(look.x).toBeLessThanOrEqual(view.x + 0.001);
      expect(look.y).toBeLessThanOrEqual(view.y + 0.001);
      expect(look.x + look.w * look.k).toBeGreaterThanOrEqual(view.x + view.w - 0.001);
      expect(look.y + look.h * look.k).toBeGreaterThanOrEqual(view.y + view.h - 0.001);
    }
  });

  it('makes cards of the finder’s answer, one for each', () => {
    const [rows, columns] = [20, 20];
    const heat = new Float32Array(rows * columns);
    const corners = new Float32Array(8 * rows * columns);
    const live = { stride: 8, unit: 64 };
    const put = (row, column, sure, w = 48) => {
      const i = row * columns + column;
      heat[i] = sure;
      [[-w / 2, -w * 0.7], [w / 2, -w * 0.7], [w / 2, w * 0.7], [-w / 2, w * 0.7]].forEach(([x, y], n) => {
        corners[2 * n * 400 + i] = x / 64;
        corners[(2 * n + 1) * 400 + i] = y / 64;
      });
    };
    put(5, 5, 0.9);
    put(5, 6, 0.6); // the same card again
    put(14, 14, 0.7);
    put(2, 15, 0.3); // not sure enough
    put(16, 3, 0.9, 6); // far too small
    const cards = cardsIn(heat, corners, rows, columns, live, { x: 100, y: 200, k: 2 });
    expect(cards.map((c) => Math.round(c.sure * 10) / 10)).toEqual([0.9, 0.7]);
    expect(cards[0].quad[0]).toEqual([100 + (5.5 * 8 - 24) * 2, expect.closeTo(200 + (5.5 * 8 - 33.6) * 2, 3)]);
    expect(quadWidth(cards[0].quad)).toBeCloseTo(96);
    expect(quadHeight(cards[0].quad)).toBeCloseTo(134.4, 3);
  });

  it('rejects corners that cannot be a card', () => {
    expect(isCardShaped(CARD)).toBe(true);
    expect(isCardShaped(flip(CARD))).toBe(true);
    expect(isCardShaped([[0, 0], [100, 140], [100, 0], [0, 140]])).toBe(false);
    expect(isCardShaped([[0, 0], [400, 0], [400, 140], [0, 140]])).toBe(false);
    expect(isCardShaped([[100, 0], [0, 0], [0, 140], [100, 140]])).toBe(false); // a mirror image
  });
});

describe('the verdict', () => {
  // Four cards: 0 and 1 are the same picture in two sets, 2 is alone, 3 has a twin we have no picture of.
  const index = buildIndex({ ids: ['base1-4', 'base4-4', 'sv01-1', 'sv01-2'], twins: [[0, 1]], unsure: [3] });
  const limits = { score: 0.7, lead: 0.2, wording: 0.6, english: 1, none: 0.5 };
  const judge = (cards, scores, more) => verdict(index, { cards, scores, same: 0.9, english: 3, ...more }, limits);

  it('is sure about a card with no look-alike, in English', () => {
    expect(judge([2, 0, 1], [0.95, 0.4, 0.4])).toMatchObject({ status: 'sure', reason: null, english: true, key: 'sv01-1', best: { cardId: 'sv01-1', score: 0.95 } });
  });

  it('never is about a reprint, but measures the lead against other cards', () => {
    const v = judge([1, 0, 2], [0.96, 0.95, 0.4]);
    expect(v).toMatchObject({ status: 'check', reason: 'reprint', key: 'base1-4' });
    expect(v.candidates.map((c) => c.cardId)).toEqual(['base4-4', 'base1-4', 'sv01-1']);
    expect(judge([0, 1, 2], [0.96, 0.95, 0.4]).key).toBe(v.key);
  });

  it('never is about a card whose look-alike has no picture', () => {
    expect(judge([3, 2], [0.95, 0.3])).toMatchObject({ status: 'check', reason: 'reprint' });
  });

  it('is not when two cards are close, or the wording isn’t English', () => {
    expect(judge([2, 0], [0.9, 0.8])).toMatchObject({ status: 'check', reason: 'unclear' });
    expect(judge([2, 0], [0.95, 0.3], { english: -4 })).toMatchObject({ status: 'check', reason: 'language', english: false });
    expect(judge([2, 0], [0.95, 0.3], { same: 0.2 })).toMatchObject({ status: 'check', reason: 'language', english: false });
  });

  it('says so when it’s none of ours', () => {
    expect(judge([2, 0], [0.4, 0.3])).toEqual({ status: 'none', reason: 'unknown', english: false, best: null, candidates: [], key: null });
  });
});

describe('the files the app downloads', () => {
  const info = JSON.parse(fs.readFileSync(ship('version.json')));
  const cards = JSON.parse(fs.readFileSync(ship('cards.json')));

  it('are complete and small enough for Cloudflare', () => {
    for (const { name, size } of Object.values(info.files)) {
      expect(fs.statSync(ship(name)).size, name).toBe(size);
      expect(size).toBeLessThan(24 * 1024 * 1024);
    }
    expect(info.files.vectors.size).toBe(info.dim * cards.ids.length);
    expect(info.files.wording.size).toBe(info.textDim * cards.ids.length);
  });

  it('still have what the first version of the phone apps asks for', () => {
    expect(info.format).toBe(1);
    expect(Object.keys(info.files)).toEqual(expect.arrayContaining(['corners', 'embed', 'text', 'vectors', 'wording', 'cards']));
  });

  it('say when they were made, so that apps know which of two is newer', () => {
    expect(info.made).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  });

  it('only name cards that are in the catalogue', () => {
    const catalogue = JSON.parse(fs.readFileSync(new URL('../public/data/catalogue-en.json', import.meta.url)));
    const known = new Set(catalogue.cards.map(([set, number]) => `${catalogue.sets[set].id}-${number}`));
    expect(new Set(cards.ids).size).toBe(cards.ids.length);
    expect(cards.ids.filter((id) => !known.has(id))).toEqual([]);
  });

  it('know that Charizard from Base Set and Base Set 2 look the same', () => {
    const charizard = cards.ids.indexOf('base1-4');
    expect(cards.twins.find((list) => list.includes(charizard)).map((i) => cards.ids[i])).toContain('base4-4');
  });

  it('know the reprints that would otherwise be taken for a dearer original', () => {
    // The 30th Celebration Classic Collection, a McDonald's card and a trainer kit's.
    expect(cards.ids).toEqual(expect.arrayContaining(['30th-c-003', '2014xy-7', 'tk-xy-sy-13']));
  });
});

describe('recognizer (web)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
    vi.useRealTimers();
  });

  async function open(answer) {
    const workers = [];
    vi.stubGlobal('Worker', class {
      constructor(url, options) {
        Object.assign(this, { url, options, sent: [], terminated: false });
        workers.push(this);
      }

      postMessage(message) {
        this.sent.push(message);
        const reply = answer(message, this);
        if (reply) queueMicrotask(() => this.onmessage({ data: { id: message.id, ...reply } }));
      }

      terminate() {
        this.terminated = true;
      }
    });
    const context = { drawImage: () => {}, getImageData: (x, y, width, height) => ({ data: new Uint8ClampedArray(width * height * 4), width, height }) };
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
    const { recognizer } = await import('../src/scan/recognizer.web.js');
    return { recognizer, workers };
  }

  const found = { status: 'sure', reason: null, best: { cardId: 'sv01-1', score: 0.9 }, candidates: [{ cardId: 'sv01-1', score: 0.9 }], ms: 5 };
  const photo = { width: 300, height: 420 };

  it('loads once and identifies', async () => {
    const { recognizer, workers } = await open((m) => ({ result: m.type === 'load' ? null : found }));
    expect(recognizer.supported).toBe(true);
    expect(recognizer.ready).toBe(false);
    await Promise.all([recognizer.load(), recognizer.load()]);
    expect(recognizer.ready).toBe(true);
    expect(await recognizer.identify(photo)).toMatchObject({ status: 'sure', best: { cardId: 'sv01-1' } });
    expect(workers.length).toBe(1);
    expect(workers[0].sent.map((m) => m.type)).toEqual(['load', 'identify']);
    expect(workers[0].sent[1].image).toMatchObject(photo);
  });

  it('reports progress', async () => {
    const { recognizer, workers } = await open((m, w) => {
      w.onmessage({ data: { type: 'progress', value: 0.5 } });
      return { result: null };
    });
    const seen = [];
    await recognizer.load({ onProgress: (v) => seen.push(v) });
    expect(seen).toEqual([0.5]);
    expect(workers[0].options).toEqual({ type: 'module' });
  });

  it('rejects when the files cannot be loaded, and can try again', async () => {
    let works = false;
    const { recognizer, workers } = await open(() => (works ? { result: null } : { error: 'Could not load embed.onnx.' }));
    await expect(recognizer.load()).rejects.toThrow('Could not load');
    expect(recognizer.ready).toBe(false);
    expect(workers[0].terminated).toBe(true);
    works = true;
    await recognizer.load();
    expect(workers.length).toBe(2);
  });

  it('rejects and starts over when the worker crashes or hangs', async () => {
    const { recognizer, workers } = await open((m) => (m.type === 'load' ? { result: null } : null));
    await recognizer.load();
    const crashed = recognizer.identify(photo);
    await vi.waitFor(() => expect(workers[0].sent.length).toBe(2));
    workers[0].onerror({});
    await expect(crashed).rejects.toThrow();
    expect(recognizer.ready).toBe(false);

    await recognizer.load();
    vi.useFakeTimers();
    const hung = expect(recognizer.identify(photo)).rejects.toThrow('too long');
    await vi.advanceTimersByTimeAsync(11000);
    await hung;
    expect(workers[1].terminated).toBe(true);
  });

  it('is patient while the download is moving, or the phone is asleep', async () => {
    const { recognizer, workers } = await open(() => null);
    vi.useFakeTimers();
    recognizer.load().catch(() => {});
    for (let i = 0; i < 6; i++) {
      await vi.advanceTimersByTimeAsync(40_000);
      workers[0].onmessage({ data: { type: 'progress', value: i / 10 } });
    }
    expect(workers[0].terminated).toBe(false);
    document.visibilityState = 'hidden';
    await vi.advanceTimersByTimeAsync(100_000);
    expect(workers[0].terminated).toBe(false);
    document.visibilityState = 'visible';
    await vi.advanceTimersByTimeAsync(46_000);
    expect(workers[0].terminated).toBe(true);
  });

  it('looks at the camera’s picture, reads the cards in it, and keeps out of the way', async () => {
    const answers = { load: null, look: { cards: [{ quad: CARD, sure: 0.9 }], light: 120 }, read: [found], photo: [{ ...found, quad: CARD }] };
    const { recognizer, workers } = await open((m) => ({ result: answers[m.type] }));
    await recognizer.load();
    const canvas = { width: 1080, height: 1920, getContext: () => ({ getImageData: (x, y, width, height) => ({ data: new Uint8ClampedArray(4), width, height }) }) };
    const view = { x: 0, y: 100, w: 1080, h: 1500 };
    expect(await recognizer.look(canvas, view)).toEqual(answers.look);
    expect(await recognizer.read([CARD])).toEqual([found]);
    expect(workers[0].sent.slice(1)).toMatchObject([{ type: 'look', view, image: { width: 1080, height: 1920 } }, { type: 'read', quads: [CARD] }]);
    // A big photo is made smaller for the scanner, and its cards are where they are in the big one.
    const [card] = await recognizer.readPhoto({ width: 4800, height: 3600 });
    expect(workers[0].sent.at(-1)).toMatchObject({ type: 'photo', image: { width: 2400, height: 1800 } });
    expect(card.quad[2]).toEqual([200, 280]);
  });

  it('can be turned off', async () => {
    const { recognizer, workers } = await open(() => ({ result: null }));
    await recognizer.load();
    recognizer.unload();
    expect(recognizer.ready).toBe(false);
    expect(workers[0].terminated).toBe(true);
  });
});

describe('recognizer (phone apps)', () => {
  // The phone's files, in memory. The app's own copies, and the site's, are public/scan.
  const disk = new Map();
  const downloads = [];
  const ours = JSON.parse(fs.readFileSync(ship('version.json')));
  let site = null; // the site's version.json, or null when it can't be reached
  // The native module puts the runtime's functions on globalThis.OrtApi; here they're never called, onnxruntime-web runs.
  const working = { install: () => ((globalThis.OrtApi = {}), true) };
  const nativeModules = { Onnxruntime: working };

  class FakeFile {
    constructor(dir, name) {
      this.name = name;
      this.path = name === undefined ? dir : `${dir.path}/${name}`;
    }
    get exists() {
      return disk.has(this.path);
    }
    get size() {
      return disk.get(this.path)?.length ?? null;
    }
    create() {
      disk.set(this.path, new Uint8Array());
    }
    delete() {
      disk.delete(this.path);
    }
    write(text) {
      disk.set(this.path, new TextEncoder().encode(text));
    }
    async text() {
      return new TextDecoder().decode(disk.get(this.path));
    }
    async bytes() {
      return this.path.startsWith('app:') ? new Uint8Array(fs.readFileSync(ship(this.path.slice(4)))) : disk.get(this.path).slice();
    }
    static async downloadFileAsync(url, file) {
      downloads.push(new URL(url).pathname.replace('/scan/', ''));
      disk.set(file.path, new Uint8Array(fs.readFileSync(ship(downloads.at(-1)))));
      return file;
    }
  }
  class FakeDirectory {
    constructor(parent, name) {
      this.path = `${parent.path}/${name}`;
    }
    get exists() {
      return true;
    }
    create() {}
    list() {
      return [...disk.keys()].filter((p) => p.startsWith(`${this.path}/`)).map((p) => new FakeFile(this, p.slice(this.path.length + 1)));
    }
  }
  const files = () => [...disk.keys()].map((p) => p.replace('doc/scan/', '')).sort();
  const nameOf = (key, info = ours) => `${key}-${info.files[key].version}`;

  async function open() {
    vi.resetModules();
    vi.doMock('react-native', () => ({ NativeModules: nativeModules, Platform: { OS: 'ios' } }));
    vi.doMock('expo-file-system', () => ({ File: FakeFile, Directory: FakeDirectory, Paths: { document: { path: 'doc' } } }));
    vi.doMock('expo-asset', () => ({ Asset: { fromModule: (name) => ({ localUri: `app:${name}`, downloadAsync: async () => {} }) } }));
    vi.doMock('expo-constants', () => ({ default: {} }));
    vi.doMock('../src/scan/bundled.js', () => ({ bundled: { info: ours, find: 'find.onnx', read: 'read.onnx', cards: () => JSON.parse(fs.readFileSync(ship('cards.json'))) } }));
    vi.doMock('../src/scan/nativePicture.js', () => ({ frameOfDataUrl: async () => grey(240, 336) }));
    vi.doMock('onnxruntime-react-native', async () => {
      const ort = await import('onnxruntime-web');
      ort.env.wasm.numThreads = 1;
      ort.env.logLevel = 'error';
      return ort;
    });
    vi.stubGlobal('fetch', async () => {
      if (!site) throw new Error('offline');
      return new Response(JSON.stringify(site), { headers: { 'content-type': 'application/json' } });
    });
    return (await import('../src/scan/recognizer.js')).recognizer;
  }
  const grey = (width, height) => ({ data: new Uint8Array(width * height * 4).fill(120), width, height });

  beforeEach(() => {
    disk.clear();
    downloads.length = 0;
    site = null;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.doUnmock('react-native');
    delete globalThis.OrtApi;
    nativeModules.Onnxruntime = working;
  });

  it('is there only where ONNX Runtime is built into the app', async () => {
    nativeModules.Onnxruntime = undefined;
    const recognizer = await open();
    expect(recognizer.supported).toBe(false);
    await expect(recognizer.identify('')).rejects.toThrow();
  });

  it('gives up, rather than closing the app, when ONNX Runtime will not start', async () => {
    nativeModules.Onnxruntime = { install: () => false };
    const recognizer = await open();
    await expect(recognizer.load()).rejects.toThrow(/could not start/);
    expect(recognizer.ready).toBe(false);
  });

  it('works at once, without a connection or a download', async () => {
    disk.set('doc/scan/embed-5a9062e967', new Uint8Array(3)); // left by the first version of the app
    const recognizer = await open();
    expect(recognizer).toMatchObject({ supported: true, download: 0, ready: false });
    const progress = [];
    await recognizer.load({ onProgress: (v) => progress.push(v) });
    expect(recognizer.ready).toBe(true);
    expect(progress.at(-1)).toBe(1);
    expect(downloads).toEqual([]);
    expect(files()).toEqual([]);

    // An upright and a sideways picture of nothing, as the camera gives them: no cards, and how light it is.
    for (const frame of [grey(720, 1280), { ...grey(1280, 720), turn: 90, order: [2, 1, 0] }]) {
      const { cards, light } = await recognizer.look(frame, { x: 0, y: 200, w: 720, h: 800 });
      expect(cards).toEqual([]);
      expect(light).toBeCloseTo(120, 0);
    }
    const [read] = await recognizer.read([[[200, 200], [500, 200], [500, 620], [200, 620]]]);
    expect(read).toMatchObject({ status: 'none', best: null, key: null });
    expect(read.vector).toHaveLength(ours.dim);
    expect(await recognizer.readPhoto(grey(600, 400))).toEqual([]);
    expect(await recognizer.identify('a photo')).toMatchObject({ status: 'none', best: null });
  }, 60000);

  it('fetches newer files for the next launch, and only what changed', async () => {
    site = { ...ours, made: '2999-01-01T00:00:00Z', files: { ...ours.files, read: { ...ours.files.read, version: 'newer' } } };
    let recognizer = await open();
    await recognizer.load();
    await vi.waitFor(() => expect(files()).toContain('version.json'));
    expect(downloads.sort()).toEqual(['cards.json', 'find.onnx', 'read.onnx']);
    downloads.length = 0;
    site = null;
    recognizer = await open();
    await recognizer.load();
    expect(recognizer.ready).toBe(true);
    expect(files()).toEqual(['version.json', nameOf('cards'), nameOf('find'), 'read-newer'].sort());

    // A damaged one doesn't matter: the app has its own.
    disk.set('doc/scan/read-newer', new Uint8Array(ours.files.read.size));
    recognizer = await open();
    await recognizer.load();
    expect(recognizer.ready).toBe(true);
    expect(files()).toEqual([]);

    // Nor does an older site.
    site = { ...ours, made: '2020-01-01T00:00:00Z' };
    recognizer = await open();
    await recognizer.load();
    await new Promise((done) => setTimeout(done, 50));
    expect(downloads).toEqual([]);
  }, 60000);
});
