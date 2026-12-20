import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildIndex, cardMatrix, flip, isCardShaped, isClear, pyramid, quadInPicture, rank, sample, scores, similarity, textStrips, wholeMatrix } from '../public/scan/pipeline.js';

const SHIP = new URL('../public/scan/', import.meta.url);
const ship = (name) => new URL(name, SHIP);

// A picture whose colours say where each pixel is: red = x, green = y.
function gradient(w, h) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([x, y, 7, 255], (y * w + x) * 4);
  return { data, width: w, height: h };
}

describe('straightening the card', () => {
  it('halves the picture until it is small', () => {
    const levels = pyramid(gradient(200, 240));
    expect(levels.map((l) => [l.w, l.h])).toEqual([[200, 240], [100, 120], [50, 60]]);
    expect([...levels[1].data.slice(0, 3)]).toEqual([1, 1, 7]);
  });

  it('reads the pixels under a tilted card', () => {
    const quad = [[40, 30], [140, 40], [150, 200], [30, 190]];
    const levels = pyramid(gradient(200, 240));
    const [w, h] = [100, 160];
    const out = sample(levels, cardMatrix(quad, w, h, 0), w, h);
    const at = (x, y) => [out[y * w + x], out[w * h + y * w + x]];
    for (const [corner, [x, y]] of [[quad[0], at(0, 0)], [quad[1], at(w - 1, 0)], [quad[2], at(w - 1, h - 1)], [quad[3], at(0, h - 1)]]) {
      expect(Math.abs(x - corner[0])).toBeLessThan(2);
      expect(Math.abs(y - corner[1])).toBeLessThan(2);
    }
    const upsideDown = sample(levels, cardMatrix(flip(quad), w, h, 0), w, h);
    expect(upsideDown[0]).toBeCloseTo(out[w * h - 1], 3);
  });

  it('shrinks by averaging instead of skipping pixels', () => {
    const w = 256;
    const data = new Uint8ClampedArray(w * w * 4);
    for (let i = 0; i < w * w; i++) data.fill((i % w) % 2 ? 255 : 0, i * 4, i * 4 + 4);
    const out = sample(pyramid({ data, width: w, height: w }), [4, 0, 0, 0, 4, 0, 0, 0, 1], 64, 64);
    expect(Math.min(...out)).toBeGreaterThan(120);
    expect(Math.max(...out)).toBeLessThan(135);
  });

  it('fits odd-shaped photos with grey bars', () => {
    const levels = pyramid(gradient(250, 100));
    const m = wholeMatrix(levels[0], 160, 224);
    const out = sample(levels, m, 160, 224, { fill: 128 });
    expect(out[0]).toBe(128);
    expect(quadInPicture([-1, -1, 1, -1, 1, 1, -1, 1], m, 160, 224)[0][0]).toBeCloseTo(0);
  });

  it('cuts the text strips from the right rows', () => {
    const levels = pyramid(gradient(200, 250));
    const quad = [[0, 0], [200, 0], [200, 250], [0, 250]];
    const out = textStrips(levels, quad, { w: 100, h: 125, rows: [[0, 10], [100, 125]] }, 0);
    expect(out.length).toBe(3 * 100 * 35);
    const green = (row) => out[100 * 35 + row * 100];
    expect(green(0)).toBeLessThan(2);
    expect(Math.abs(green(10) - 200.5)).toBeLessThan(1);
  });

  it('rejects corners that cannot be a card', () => {
    expect(isCardShaped([[0, 0], [100, 0], [100, 140], [0, 140]])).toBe(true);
    expect(isCardShaped([[0, 0], [100, 140], [100, 0], [0, 140]])).toBe(false);
    expect(isCardShaped([[0, 0], [400, 0], [400, 140], [0, 140]])).toBe(false);
    expect(isCardShaped([[0, 0], [10, 0], [10, 14], [0, 14]])).toBe(false);
  });
});

describe('the verdict', () => {
  // Four cards: 0 and 1 are the same picture in two sets, 2 is alone, 3 has an unpictured twin.
  const index = buildIndex(new Int8Array([127, 0, 0, 120, 10, 0, 0, 127, 0, 0, 0, 127]).buffer, 3, {
    ids: ['base1-4', 'base4-4', 'sv01-1', 'sv01-2'],
    twins: [[0, 1]],
    unsure: [3],
  });
  const limits = { score: 0.6, lead: 0.2 };
  const judge = (v) => rank(index, scores(index, v));

  it('is clear about a card with no look-alike', () => {
    const r = judge([0, 1, 0]);
    expect(r.candidates[0]).toEqual({ cardId: 'sv01-1', score: 1 });
    expect(r.lead).toBeGreaterThan(0.8);
    expect(isClear(r, limits)).toBe(true);
  });

  it('never is about a reprint, but measures the lead against other cards', () => {
    const r = judge([1, 0, 0]);
    expect(r.candidates.slice(0, 2).map((c) => c.cardId)).toEqual(['base1-4', 'base4-4']);
    expect(r.lead).toBeCloseTo(1);
    expect(isClear(r, limits)).toBe(false);
  });

  it('never is about a card whose look-alike has no picture', () => {
    expect(isClear(judge([0, 0, 1]), limits)).toBe(false);
  });

  it('is not clear when two different cards are close', () => {
    expect(isClear(judge([0, 0.75, 0.66]), limits)).toBe(false);
  });

  it('compares the wording with one card', () => {
    expect(similarity(new Int8Array([0, 50, 100, 0]), 1, [0.6, 0.8])).toBeCloseTo(0.6);
  });

  it('refuses a damaged index', () => {
    expect(() => buildIndex(new Int8Array(6).buffer, 3, { ids: ['a'], twins: [], unsure: [] })).toThrow();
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

  it('can be turned off', async () => {
    const { recognizer, workers } = await open(() => ({ result: null }));
    await recognizer.load();
    recognizer.unload();
    expect(recognizer.ready).toBe(false);
    expect(workers[0].terminated).toBe(true);
  });
});

describe('recognizer (phone apps)', () => {
  // The phone's files, in memory. The site's files are public/scan.
  const disk = new Map();
  const downloads = [];
  let online = true;
  // The native module puts the runtime's functions on globalThis.OrtApi; here they're never called, onnxruntime-web runs.
  const working = { install: () => ((globalThis.OrtApi = {}), true) };
  const nativeModules = { Onnxruntime: working };

  class FakeFile {
    constructor(dir, name) {
      this.name = name;
      this.path = `${dir.path}/${name}`;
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
      return disk.get(this.path).slice();
    }
    static async downloadFileAsync(url, file) {
      if (!online) throw new Error('offline');
      downloads.push(new URL(url).pathname);
      disk.set(file.path, new Uint8Array(fs.readFileSync(ship(new URL(url).pathname.replace('/scan/', '')))));
      return file;
    }
  }
  class FakeDirectory {
    constructor(parent, name) {
      this.path = `${parent.path}/${name}`;
    }
    create() {}
    list() {
      return [...disk.keys()].filter((p) => p.startsWith(`${this.path}/`)).map((p) => new FakeFile(this, p.slice(this.path.length + 1)));
    }
  }

  async function open() {
    vi.resetModules();
    vi.doMock('react-native', () => ({ NativeModules: nativeModules, Platform: { OS: 'ios' } }));
    vi.doMock('expo-file-system', () => ({ File: FakeFile, Directory: FakeDirectory, Paths: { document: { path: 'doc' } } }));
    vi.doMock('expo-constants', () => ({ default: {} }));
    vi.doMock('onnxruntime-react-native', async () => {
      const ort = await import('onnxruntime-web');
      ort.env.wasm.numThreads = 1;
      ort.env.logLevel = 'error';
      return ort;
    });
    vi.stubGlobal('fetch', async (url) => {
      if (!online) throw new Error('offline');
      return new Response(fs.readFileSync(ship('version.json')), { headers: { 'content-type': 'application/json' } });
    });
    return (await import('../src/scan/recognizer.js')).recognizer;
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.doUnmock('react-native');
    delete globalThis.OrtApi;
    nativeModules.Onnxruntime = working;
    online = true;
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

  it('downloads the models once, runs them, and works offline from then on', async () => {
    disk.clear();
    downloads.length = 0;
    let recognizer = await open();
    expect(recognizer.supported).toBe(true);
    const progress = [];
    await recognizer.load({ onProgress: (v) => progress.push(v) });
    expect(recognizer.ready).toBe(true);
    expect(progress.at(-1)).toBe(1);
    // Everything but the browser's runtime, which the phone doesn't need.
    expect(downloads.map((p) => p.split('/').pop()).sort()).toEqual(['cards.json', 'corners.onnx', 'embed.onnx', 'text.onnx', 'vectors.bin', 'wording.bin']);

    // A grey JPEG, as the camera's shots are: the models run, and find no card in it.
    const { encode } = await import('jpeg-js');
    const [w, h] = [240, 336];
    const jpeg = encode({ data: new Uint8Array(w * h * 4).fill(120), width: w, height: h }, 80).data;
    const result = await recognizer.identify(`data:image/jpeg;base64,${Buffer.from(jpeg).toString('base64')}`);
    expect(result.status).toBe('none');
    expect(result.best).toBe(null);

    // Next launch, with no connection: nothing is downloaded and it still starts.
    recognizer.unload();
    online = false;
    downloads.length = 0;
    recognizer = await open();
    await recognizer.load();
    expect(recognizer.ready).toBe(true);
    expect(downloads).toEqual([]);
  }, 60000);

  it('needs a connection the first time', async () => {
    disk.clear();
    online = false;
    const recognizer = await open();
    await expect(recognizer.load()).rejects.toThrow(/connection/);
    expect(recognizer.ready).toBe(false);
  });
});
