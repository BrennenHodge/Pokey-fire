// The camera's eye: finding a card in a picture, and deciding when to take one.
import { describe, expect, it } from 'vitest';
import { guideRect, likeness, lookAt, looksEmpty, padRect, sharpness, visibleRect } from '../src/scan/analyze.js';
import { createAutoCapture } from '../src/scan/autoCapture.js';
import { CARD_ASPECT, findCard, findCardInPhoto, quadOf } from '../src/scan/findCard.js';

const W = 180;
const H = 248;
const GUIDE = { x: 29, y: 40, w: 122, h: 122 / CARD_ASPECT };

const random = (seed) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

// ---- Made-up pictures ----

/** A card's own pixels, for u and v from 0 to 1: a border, a frame, some art and lines of text. */
function makeCard(seed, { border = 150 + (seed % 3) * 35 } = {}) {
  const rnd = random(seed * 97 + 5);
  const blobs = Array.from({ length: 14 }, () => ({ x: rnd(), y: 0.1 + rnd() * 0.45, r: 0.05 + rnd() * 0.16, l: 30 + rnd() * 200 }));
  const words = Array.from({ length: 9 }, () => 0.35 + rnd() * 0.5);
  const paper = 120 + rnd() * 90;
  return (u, v) => {
    if (u < 0.045 || u > 0.955 || v < 0.033 || v > 0.967) return border;
    if (v > 0.11 && v < 0.54 && u > 0.09 && u < 0.91) return blobs.reduce((l, b) => ((u - b.x) ** 2 + ((v - b.y) * 1.4) ** 2 < b.r ** 2 ? b.l : l), paper * 0.7);
    const row = Math.floor((v - 0.58) / 0.042);
    if (row >= 0 && row < 9 && (v - 0.58) % 0.042 < 0.018 && u > 0.12 && u < 0.12 + words[row] * 0.8 && (u * 60) % 2 < 1.4) return 40;
    return paper;
  };
}

const TABLES = {
  plain: (grey) => () => grey,
  wood: (grey) => (x, y) => grey + 14 * Math.sin(y / 5 + Math.sin(x / 40) * 2) + 6 * Math.sin(y / 1.7),
  cloth: (grey) => (x, y) => grey + 16 * Math.sin(x * 1.9) * Math.sin(y * 1.9),
  blotchy: (grey) => (x, y) => grey + 30 * Math.sin(x / 31 + 1) * Math.cos(y / 43) + 18 * Math.sin((x + y) / 17),
};

/** A grey picture of `card` on a table. tilt in degrees; sleeve: a clear one round it; glare: how bright a patch of it. */
function scene({ card = null, table = TABLES.plain(70), tilt = 0, size = 0.9, dx = 0, dy = 0, sleeve = false, glare = 0, noise = 3, seed = 1, w = W, h = H, guide = GUIDE }) {
  const rnd = random(seed * 31 + 7);
  const cw = guide.w * size;
  const ch = cw / CARD_ASPECT;
  const cx = guide.x + guide.w / 2 + dx;
  const cy = guide.y + guide.h / 2 + dy;
  const cos = Math.cos((tilt * Math.PI) / 180);
  const sin = Math.sin((tilt * Math.PI) / 180);
  const at = (x, y) => {
    const px = (x - cx) * cos + (y - cy) * sin;
    const py = -(x - cx) * sin + (y - cy) * cos;
    const u = px / cw + 0.5;
    const v = py / ch + 0.5;
    let l = table(x, y);
    if (!card) return l;
    if (sleeve && Math.abs(px) < cw * 0.53 && Math.abs(py) < ch * 0.52) l = l * 0.9 + 18;
    if (u >= 0 && u <= 1 && v >= 0 && v <= 1) l = card(u, v);
    else if (px > 0 && u < 1.02 && v > 0.02 && v < 1.02) l *= 0.82; // a bit of shadow
    if (glare) l += glare * Math.exp(-(((u - 0.3) / 0.16) ** 2) - ((v - 0.35) / 0.2) ** 2);
    return l;
  };
  const gray = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let l = 0;
      for (const ox of [0.17, 0.5, 0.83]) for (const oy of [0.17, 0.5, 0.83]) l += at(x + ox, y + oy);
      gray[y * w + x] = Math.max(0, Math.min(255, l / 9 + (rnd() + rnd() - 1) * noise * 1.7));
    }
  }
  const corner = (u, v) => [cx + (u - 0.5) * cw * cos - (v - 0.5) * ch * sin, cy + (u - 0.5) * cw * sin + (v - 0.5) * ch * cos];
  return { gray, quad: [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)], cw };
}

/** How far the worst corner is from where it should be, as a share of the card's width. */
const error = (found, quad, cw) => Math.max(...found.quad.map(([x, y], i) => Math.hypot(x - quad[i][0], y - quad[i][1]))) / cw;

function hitRate(make, n = 24) {
  let hits = 0;
  for (let i = 0; i < n; i++) {
    const rnd = random(i * 13 + 3);
    const spread = (k) => (rnd() - 0.5) * 2 * k;
    const { gray, quad, cw } = scene({ seed: i + 1, size: 0.82 + rnd() * 0.16, dx: spread(5), dy: spread(6), tilt: spread(4), ...make(i, rnd) });
    const found = findCard(gray, W, H, GUIDE);
    if (found && error(found, quad, cw) < 0.12) hits++;
  }
  return hits / n;
}

describe('findCard', () => {
  const suites = {
    'on a plain table': (i, rnd) => ({ card: makeCard(i), table: TABLES.plain(40 + rnd() * 50) }),
    'tilted up to 8 degrees': (i) => ({ card: makeCard(i), tilt: i % 2 ? 8 : -8 }),
    'on wood': (i) => ({ card: makeCard(i), table: TABLES.wood(85) }),
    'on cloth': (i) => ({ card: makeCard(i), table: TABLES.cloth(90) }),
    'on a blotchy background': (i) => ({ card: makeCard(i), table: TABLES.blotchy(80) }),
    'in a sleeve': (i) => ({ card: makeCard(i), sleeve: true }),
    'with glare on it': (i) => ({ card: makeCard(i), glare: 150 }),
    'with camera noise': (i) => ({ card: makeCard(i), noise: 9 }),
    'with a white border on a white table': (i) => ({ card: makeCard(i, { border: 238 }), table: TABLES.plain(212) }),
    'with a dark border on a dark table': (i) => ({ card: makeCard(i, { border: 62 }), table: TABLES.plain(36) }),
  };
  it.each(Object.entries(suites))('finds a card %s', (_, make) => {
    expect(hitRate(make)).toBeGreaterThanOrEqual(0.9);
  });

  it('sees nothing where there is no card', () => {
    let alarms = 0;
    for (let i = 0; i < 20; i++) for (const table of Object.values(TABLES)) if (findCard(scene({ table: table(50 + i * 8), seed: i + 1, noise: 5 }).gray, W, H, GUIDE)) alarms++;
    expect(alarms).toBe(0);
  });

  it('leaves alone a card that is half out of the frame, or far too small', () => {
    expect(findCard(scene({ card: makeCard(3), dx: 70 }).gray, W, H, GUIDE)).toBeNull();
    expect(findCard(scene({ card: makeCard(3), size: 0.35 }).gray, W, H, GUIDE)).toBeNull();
  });

  it('finds cards of any size in photos, upright or sideways', () => {
    for (const [w, h, size] of [[180, 320, 1.2], [180, 240, 0.8], [320, 180, 0.7]]) {
      const gw = Math.min(w, h * CARD_ASPECT) * 0.74;
      const guide = { x: (w - gw) / 2, y: (h - gw / CARD_ASPECT) / 2, w: gw, h: gw / CARD_ASPECT };
      const { gray, quad, cw } = scene({ card: makeCard(4), w, h, guide, size, tilt: 3 });
      const found = findCardInPhoto(gray, w, h);
      expect(found, `${w} x ${h}`).not.toBeNull();
      expect(error(found, quad, cw)).toBeLessThan(0.12);
    }
  });
});

describe('looking at pictures', () => {
  it('fits the guide into any viewfinder, card-shaped and in the middle', () => {
    for (const [w, h] of [[390, 518], [360, 314], [1000, 580], [320, 120]]) {
      const g = guideRect(w, h, { share: 0.74, top: 16, bottom: 60 });
      expect(g.w / g.h).toBeCloseTo(CARD_ASPECT, 5);
      expect(g.x * 2 + g.w).toBeCloseTo(w, 5);
      expect(g.w).toBeLessThanOrEqual(w);
      expect(g.y + g.h).toBeLessThanOrEqual(h - 60 + 0.01);
    }
  });

  it('knows which part of the camera picture is showing', () => {
    expect(visibleRect(390, 520, 1080, 1920)).toEqual({ x: 0, y: 240, w: 1080, h: 1440 });
    expect(padRect({ x: 5, y: 5, w: 100, h: 100 }, 0.1, 108, 200)).toEqual({ x: 0, y: 0, w: 108, h: 115 });
  });

  it('tells sharp from blurred', () => {
    const { gray } = scene({ card: makeCard(2) });
    const soft = new Float32Array(gray.length);
    for (let y = 3; y < H - 3; y++) for (let x = 3; x < W - 3; x++) {
      let s = 0;
      for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) s += gray[(y + j) * W + x + i];
      soft[y * W + x] = s / 49;
    }
    expect(sharpness(gray, W, H)).toBeGreaterThan(sharpness(soft, W, H) * 2);
  });

  it('recognises the card it just saw, wherever it is and however bright', () => {
    const a = scene({ card: makeCard(1) });
    const b = scene({ card: makeCard(1), dx: 8, tilt: 5, size: 0.8, seed: 9 });
    const c = scene({ card: makeCard(8) });
    const look = ({ gray, quad }, k = 1) => lookAt(gray.map((l) => l * k), W, H, quad);
    expect(likeness(look(a), look(b, 0.7))).toBeGreaterThan(0.85);
    expect(likeness(look(a), look(c))).toBeLessThan(0.55);
  });

  it('spots empty binder pockets', () => {
    const pocket = { x: 10, y: 10, w: 160, h: 228 };
    expect(looksEmpty(scene({ table: TABLES.plain(30) }).gray, W, pocket)).toBe(true);
    expect(looksEmpty(scene({ table: TABLES.plain(235), noise: 4 }).gray, W, pocket)).toBe(true);
    expect(looksEmpty(scene({ card: makeCard(5), size: 1.2 }).gray, W, pocket)).toBe(false);
  });
});

describe('createAutoCapture', () => {
  const pictures = new Map();
  const picture = (name) => {
    if (!pictures.has(name)) pictures.set(name, name === 'none' ? scene({ seed: 3 }).gray : scene({ card: makeCard(name) }).gray);
    return pictures.get(name);
  };
  const quad = quadOf({ x: GUIDE.x + 6, y: GUIDE.y + 8, w: GUIDE.w * 0.9, h: GUIDE.h * 0.9 });

  /** A camera pointed at things: show(card, ms, { sharp, shift, seen, px, every }) resolves to what happened. */
  function rig(options) {
    const auto = createAutoCapture(options);
    let t = 1000;
    const frame = (card, { sharp = 1, shift = 0, seen = true, px = 500 } = {}) => ({
      t,
      gray: picture(card),
      w: W,
      h: H,
      found: card !== 'none' && seen ? { quad: quad.map(([x, y]) => [x + shift, y]) } : null,
      sharp,
      cardPx: px,
      minPx: 300,
      guide: GUIDE,
    });
    return {
      auto,
      frame,
      rest: (ms) => {
        t += ms;
        auto.resume(t);
      },
      show(card, ms, { every = 60, ...how } = {}) {
        const start = t;
        const shots = [];
        let last = null;
        let kept = 0;
        for (let i = 0; t < start + ms; i++, t += every) {
          const value = Object.fromEntries(Object.entries(how).map(([k, v]) => [k, typeof v === 'function' ? v(i, t - start) : v]));
          last = auto.step(frame(card, value));
          if (last.keep) kept++;
          if (last.capture) shots.push({ at: t - start, kept });
        }
        return { shots, status: last.status };
      },
    };
  }

  it.each([55, 110, 160])('takes a steady, sharp card within a third of a second, looking every %i ms', (every) => {
    const { shots } = rig().show(1, 2000, { every });
    expect(shots).toHaveLength(1);
    expect(shots[0].at).toBeLessThanOrEqual(every === 160 ? 320 : 250);
    expect(shots[0].kept).toBeGreaterThan(0);
  });

  it('doesn’t stall while the focus hunts or the light flickers', () => {
    const hunting = (i) => 0.5 + 0.45 * Math.sin(i * 0.9);
    const { shots } = rig().show(1, 2000, { sharp: hunting });
    expect(shots).toHaveLength(1);
    expect(shots[0].at).toBeLessThanOrEqual(450);
  });

  it('doesn’t stall when the outline comes and goes, or a hand trembles', () => {
    expect(rig().show(1, 2000, { seen: (i) => i % 3 !== 2 }).shots[0].at).toBeLessThanOrEqual(400);
    expect(rig().show(1, 2000, { shift: (i) => Math.sin(i * 1.7) * 3 }).shots[0].at).toBeLessThanOrEqual(300);
    expect(rig().show(1, 2000, { shift: (i) => Math.sin(i * 1.7) * 6 }).shots[0].at).toBeLessThanOrEqual(400);
  });

  it('settles for a soft picture rather than never taking one', () => {
    expect(rig().show(1, 3000, { sharp: 0.3 }).shots[0].at).toBeLessThanOrEqual(700);
    expect(rig().show(1, 3000, { sharp: 0.05 }).shots[0].at).toBeLessThanOrEqual(1400);
  });

  it('waits for a card that’s moving, or too far away', () => {
    expect(rig().show(1, 2000, { shift: (i) => (i % 2) * 20 }).shots).toHaveLength(0);
    const far = rig().show(1, 2000, { px: 200 });
    expect(far.shots).toHaveLength(0);
    expect(far.status).toBe('closer');
  });

  it.each([55, 160])('waits for a card sliding steadily across the frame, looking every %i ms', (every) => {
    expect(rig().show(1, 2000, { every, shift: (i, ms) => ms * 0.06 }).shots).toHaveLength(0);
  });

  it('starts again for a card swapped in where the last one lay, and takes the new one', () => {
    const r = rig();
    const soft = r.show(1, 420, { sharp: 0.3 });
    expect(soft.shots).toHaveLength(0);
    const swapped = r.show(8, 1500);
    expect(swapped.shots).toHaveLength(1);
    expect(swapped.shots[0].at).toBeGreaterThanOrEqual(100); // held still for itself, not on the last card's time
  });

  it('takes a card once, however long it stays and wherever it drifts', () => {
    const r = rig();
    expect(r.show(1, 10_000, { shift: (i) => Math.sin(i / 12) * 14 }).shots).toHaveLength(1);
    expect(r.show(1, 3000, { seen: (i) => i % 9 > 3 }).shots).toHaveLength(0);
    expect(r.show(1, 500).status).toBe('next');
  });

  it('takes the next card as soon as it replaces the last', () => {
    const r = rig();
    r.show(1, 800);
    const { shots } = r.show(8, 2000);
    expect(shots).toHaveLength(1);
    expect(shots[0].at).toBeLessThanOrEqual(700);
  });

  it('takes a second copy once the first has been taken away', () => {
    const r = rig();
    r.show(1, 800);
    r.show('none', 400);
    expect(r.show(1, 400).shots).toHaveLength(0); // a wobble, not a second copy
    r.show('none', 1400);
    expect(r.show(1, 1500).shots).toHaveLength(1);
  });

  it('doesn’t take the same card again after a break, but does on request', () => {
    const r = rig();
    r.show(1, 800);
    r.rest(60_000);
    expect(r.show(1, 2000).shots).toHaveLength(0);
    r.auto.again();
    expect(r.show(1, 1000).shots).toHaveLength(1);
  });

  it('doesn’t repeat a picture taken with the shutter', () => {
    const r = rig();
    r.auto.taken(r.frame(1));
    expect(r.show(1, 2000).shots).toHaveLength(0);
  });

  it('suggests the shutter after four seconds without a picture', () => {
    expect(rig().show('none', 3500).status).toBe('search');
    expect(rig().show('none', 4500).status).toBe('tap');
    expect(rig().show(1, 4500, { shift: (i) => (i % 2) * 20 }).status).toBe('tap');
  });
});
