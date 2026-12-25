// The camera's eye: following cards from picture to picture, and taking each one once.
import { describe, expect, it } from 'vitest';
import { flip, quadCentre } from '../public/scan/pipeline.js';
import { behind, boxOf, inSight, onScreen, padRect, quadOf, turnOf, visibleRect } from '../src/scan/frame.js';
import { createWatcher } from '../src/scan/live.js';
import { createScanLoop } from '../src/scan/scanLoop.js';
import { worthTaking } from '../src/scan/worthTaking.js';

describe('places on the screen and in the picture', () => {
  it('knows which part of the picture is showing', () => {
    expect(visibleRect(390, 700, 1080, 1920)).toEqual({ x: expect.closeTo(5.14, 1), y: 0, w: expect.closeTo(1069.7, 1), h: 1920 });
    const area = { x: 0, y: 44, w: 390, h: 400 };
    const there = behind(area, 390, 700, 1080, 1920);
    const [topLeft, , bottomRight] = onScreen(quadOf(there), 390, 700, 1080, 1920);
    expect(topLeft).toEqual([expect.closeTo(0), expect.closeTo(44)]);
    expect(bottomRight).toEqual([expect.closeTo(390), expect.closeTo(444)]);
  });

  it('looks at all of the picture that shows, and a little more where there is more', () => {
    expect(inSight(390, 844, 1080, 1920)).toEqual({ x: 43, y: 0, w: 994, h: 1920 });
    expect(inSight(1000, 500, 1920, 1080)).toEqual({ x: 0, y: 2, w: 1920, h: 1076 });
  });

  it('boxes, pads and measures the turn of a card', () => {
    const quad = quadOf({ x: 10, y: 20, w: 100, h: 140 });
    expect(boxOf(quad)).toEqual({ x: 10, y: 20, w: 100, h: 140 });
    expect(padRect({ x: 10, y: 20, w: 100, h: 140 }, 0.2, 115, 1000)).toEqual({ x: 0, y: 0, w: 115, h: 188 });
    expect(turnOf(quad)).toBeCloseTo(0);
    expect(Math.abs(turnOf(flip(quad)))).toBeCloseTo(180);
  });

  it('leaves out of a photo what it doesn’t know, unless that’s everything', () => {
    const [known, not] = [{ status: 'check' }, { status: 'none' }];
    expect(worthTaking([known, not], 'en')).toEqual([known]);
    expect(worthTaking([not], 'en')).toEqual([not]);
    expect(worthTaking([known, not], 'ja')).toEqual([known, not]);
  });
});

// ---- A made-up table with cards on it, and a scanner that knows them ----

const STEP = 70; // ms between pictures
const vectors = {};
const vectorOf = (name) => (vectors[name] ??= Array.from({ length: 64 }, (_, i) => (i === Object.keys(vectors).length ? 1 : 0)));
const at = (x, y, { w = 260, turn = 0 } = {}) => {
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  return [[-0.5, -0.7], [0.5, -0.7], [0.5, 0.7], [-0.5, 0.7]].map(([u, v]) => [x + w * (u * cos - v * sin), y + w * (u * sin + v * cos)]);
};
const read = (name, { status = 'sure', reason = null, score = 0.95, sharp = 0.8 } = {}) =>
  status === 'none' ? { status, reason: 'unknown', key: null, best: null, candidates: [], score: 0.3, sharp, vector: vectorOf(name) } : { status, reason, key: name, best: { cardId: name }, candidates: [{ cardId: name }], score, sharp, vector: vectorOf(name) };

/** table: what's on it now: [{ name, quad, ...how it reads }]. at most `most` are read for each picture. */
function setup({ most = 4, ...how } = {}) {
  const watcher = createWatcher(how);
  let t = 1000;
  const out = [];
  const look = (table, ms = STEP) => {
    for (const end = t + ms; t < end; t += STEP) {
      watcher.look(t, table.map(({ quad, sure = 0.9 }) => ({ quad, sure })), 130);
      const reads = watcher.next(most).map(({ id, quad }) => {
        const [x, y] = quadCentre(quad);
        const card = table.find((c) => Math.hypot(quadCentre(c.quad)[0] - x, quadCentre(c.quad)[1] - y) < 30);
        return { id, ...read(card.name, card), quad };
      });
      out.push(...watcher.heard(t + 30, reads));
    }
  };
  const taken = () => out.splice(0).map((s) => (s.kind === 'card' ? s.known.best.cardId : `${s.kind}: ${s.known?.key ?? '?'}`));
  return { watcher, look, taken, time: () => t };
}

describe('the watcher', () => {
  it('takes a card the first time it sees it, wherever it is and however it’s turned', () => {
    for (const quad of [at(200, 300), at(800, 1500, { turn: 37 }), at(500, 900, { w: 700, turn: -90 }), at(540, 960, { w: 110 })]) {
      const s = setup();
      s.look([{ name: 'a', quad }]);
      expect(s.taken()).toEqual(['a']);
      s.look([{ name: 'a', quad }], 5000);
      expect(s.taken()).toEqual([]);
      expect(s.watcher.status()).toBe('next');
    }
  });

  it('takes five cards on a table at once, each of them once', () => {
    const s = setup();
    const table = ['a', 'b', 'c', 'd', 'e'].map((name, i) => ({ name, quad: at(200 + (i % 3) * 330, 400 + Math.floor(i / 3) * 500, { turn: i * 9 - 20 }) }));
    s.look(table, STEP * 2);
    expect(s.taken().sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
    s.look(table, 6000);
    expect(s.taken()).toEqual([]);
    expect(s.watcher.marks().map((m) => m.state)).toEqual(Array(5).fill('done'));
    expect(new Set(s.watcher.marks().map((m) => m.ref)).size).toBe(5);
  });

  it('isn’t confused by a moving phone, or a card that flickers', () => {
    const s = setup();
    for (let i = 0; i < 40; i++) {
      const table = ['a', 'b', 'c'].map((name, n) => ({ name, quad: at(200 + n * 330 + i * 9, 600 + i * 6) }));
      s.look(i % 5 === 3 ? table.slice(1) : table);
    }
    expect(s.taken().sort()).toEqual(['a', 'b', 'c']);
  });

  it('takes the next card as soon as it’s put on top of the last', () => {
    const s = setup();
    for (const name of ['a', 'b', 'c', 'd']) s.look([{ name, quad: at(540, 900) }], 700);
    expect(s.taken()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('also when it can’t tell what that next card is by itself', () => {
    const s = setup();
    s.look([{ name: 'a', quad: at(540, 900) }], 900);
    s.look([{ name: 'b', status: 'check', reason: 'language', quad: at(540, 900) }], 900);
    s.look([{ name: 'c', quad: at(540, 900) }], 900);
    expect(s.taken()).toEqual(['a', 'photo: b', 'c']);
  });

  it('counts copies: side by side, and one after another in a pile', () => {
    const side = setup();
    side.look([{ name: 'a', quad: at(300, 900) }], 1000);
    side.look([{ name: 'a', quad: at(300, 900) }, { name: 'a', quad: at(800, 900) }], 1500);
    expect(side.taken()).toEqual(['a', 'a']);
    const pile = setup();
    for (const name of ['a', 'b', 'a']) pile.look([{ name, quad: at(540, 900) }], 1600);
    expect(pile.taken()).toEqual(['a', 'b', 'a']);
  });

  it('says so, and no more, when the camera comes back to a card', () => {
    const s = setup();
    const table = [{ name: 'a', quad: at(300, 900) }, { name: 'b', quad: at(800, 900) }];
    s.look(table, 500);
    s.taken();
    s.look([], 3000);
    s.look(table, 1000);
    expect(s.taken().sort()).toEqual(['again: a', 'again: b']);
    s.look([], 600); // a blink isn't leaving
    s.look(table, 1000);
    expect(s.taken()).toEqual([]);
  });

  it('forgets a card on request, and takes it again', () => {
    const s = setup();
    const table = [{ name: 'a', quad: at(300, 900) }, { name: 'b', quad: at(800, 900) }];
    s.look(table, 500);
    s.taken();
    const [{ ref }] = s.watcher.marks();
    s.watcher.again([ref]);
    s.look(table, 500);
    expect(s.taken()).toHaveLength(1);
  });

  it('asks for help with a card it can’t tell apart, but not over a blurred one', () => {
    const reprint = { name: 'a', status: 'check', reason: 'reprint', quad: at(540, 900) };
    const s = setup();
    s.look([{ ...reprint, sharp: 0.1 }], 1500);
    expect(s.taken()).toEqual([]);
    expect(s.watcher.status()).toBe('still');
    s.look([reprint], 500);
    expect(s.taken()).toEqual(['photo: a']);
    s.look([reprint], 5000);
    expect(s.taken()).toEqual([]);
  });

  it('gives an unclear card a while, and settles when a better look makes it sure', () => {
    const s = setup();
    const unclear = { name: 'a', status: 'check', reason: 'unclear', score: 0.7, quad: at(540, 900) };
    s.look([unclear], 1000);
    expect(s.taken()).toEqual([]);
    s.look([{ name: 'a', quad: at(540, 900) }], 300);
    expect(s.taken()).toEqual(['a']);
    const slow = setup();
    slow.look([unclear], 3000);
    expect(slow.taken()).toEqual(['photo: a']);
  });

  it('leaves what isn’t a card we know alone, unless it’s plainly what’s being shown', () => {
    const s = setup();
    const coaster = { name: 'x', status: 'none', quad: at(300, 900) };
    s.look([coaster, { name: 'a', quad: at(800, 900) }], 6000);
    expect(s.taken()).toEqual(['a']);
    const alone = setup();
    alone.look([coaster], 6000);
    expect(alone.taken()).toEqual(['photo: ?']);
  });

  it('takes a picture of every card in a language it can’t read', () => {
    const s = setup({ foreign: () => true });
    s.look([{ name: 'a', status: 'check', reason: 'language', quad: at(300, 900) }, { name: 'x', status: 'none', quad: at(800, 900) }], 1500);
    expect(s.taken()).toHaveLength(2);
    s.look([{ name: 'a', status: 'check', reason: 'language', quad: at(300, 900) }], 1500);
    expect(s.taken()).toEqual([]);
  });

  it('waits for the button when told to, then takes all of them', () => {
    const s = setup({ quiet: () => true });
    const table = [{ name: 'a', quad: at(300, 900) }, { name: 'b', status: 'check', reason: 'unclear', quad: at(800, 900) }];
    s.look(table, 4000);
    expect(s.taken()).toEqual([]);
    const press = () => s.watcher.takeAll(s.time()).map((x) => `${x.kind}: ${x.known?.key}`).sort();
    expect(press()).toEqual(['card: a', 'photo: b']);
    s.look(table, 500);
    expect(press()).toEqual(['again: a', 'again: b']);
    expect(s.taken()).toEqual([]);
  });

  it('says what would help', () => {
    const { watcher } = setup();
    watcher.look(0, [], 130);
    expect(watcher.status()).toBe('search');
    watcher.look(500, [], 12);
    expect(watcher.status()).toBe('dark');
    watcher.look(1000, [{ quad: at(500, 500, { w: 60 }), sure: 0.9 }], 130);
    expect(watcher.status()).toBe('closer');
  });

  it('draws the outline where the reader says the edge is, also as the card moves', () => {
    const watcher = createWatcher();
    const exact = at(540, 900);
    const rough = exact.map(([x, y], i) => [x + [9, -7, 5, -8][i], y + [-6, 8, 7, -9][i]]);
    watcher.look(0, [{ quad: rough, sure: 0.9 }]);
    const [{ id }] = watcher.next(1);
    const [shot] = watcher.heard(20, [{ id, ...read('a'), quad: exact }]);
    shot.quad.forEach((p, i) => p.forEach((n, k) => expect(n).toBeCloseTo(exact[i][k])));
    const moved = (q) => q.map(([x, y]) => [x + 80, y + 40]);
    watcher.look(70, [{ quad: moved(rough), sure: 0.9 }]);
    watcher.marks()[0].quad.forEach((p, i) => p.forEach((n, k) => expect(n).toBeCloseTo(moved(exact)[i][k])));
  });
});

describe('the scan loop', () => {
  function scanner(table, { auto = true, ms = 30 } = {}) {
    let t = 1000;
    const calls = [];
    const recognizer = {
      look: async () => {
        t += 20;
        return { cards: table().map(({ quad }) => ({ quad, sure: 0.9 })), light: 130 };
      },
      read: async (quads) => {
        t += ms * quads.length;
        calls.push(quads.length);
        return quads.map((quad) => ({ ...read(table().find((c) => c.quad === quad || quadCentre(c.quad)[0] === quadCentre(quad)[0]).name), quad }));
      },
    };
    const loop = createScanLoop({ recognizer, settings: () => ({ auto, foreign: false }), now: () => t });
    return { loop, calls, wait: (n) => (t += n) };
  }
  const table = ['a', 'b', 'c', 'd', 'e'].map((name, i) => ({ name, quad: at(150 + i * 300, 900) }));

  it('gets through a table in a few pictures, showing outlines at once', async () => {
    const s = scanner(() => table);
    const seen = [];
    const names = [];
    for (let i = 0; i < 4; i++) {
      const { shots } = await s.loop.step({}, {}, (marks) => seen.push(marks.length));
      names.push(...shots.map((x) => x.known.best.cardId));
    }
    expect(seen[0]).toBe(5);
    expect(names.sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('reads fewer at a time on a slow phone, so the outlines keep up', async () => {
    const s = scanner(() => table, { ms: 400 });
    for (let i = 0; i < 8; i++) await s.loop.step({}, {}, () => {});
    expect(s.calls.slice(2).every((n) => n === 1)).toBe(true);
  });

  it('reads and takes everything in view when the button is pressed', async () => {
    const s = scanner(() => table, { auto: false });
    expect((await s.loop.step({}, {}, () => {})).shots).toEqual([]);
    s.loop.press();
    const { shots, pressed } = await s.loop.step({}, {}, () => {});
    expect(pressed).toBe(true);
    expect(shots.map((x) => x.kind)).toEqual(Array(5).fill('card'));
    expect((await s.loop.step({}, {}, () => {})).shots).toEqual([]);
  });

  it('rests more when there’s been nothing to see for a while', async () => {
    let cards = table;
    const s = scanner(() => cards);
    await s.loop.step({}, {}, () => {});
    expect(s.loop.rest(100)).toBe(25);
    cards = [];
    for (let i = 0; i < 3; i++) {
      await s.loop.step({}, {}, () => {});
      s.wait(5000);
    }
    expect(s.loop.rest(100)).toBe(250);
  });
});
