// Watches what the camera sees and decides what to do about it. Every card in view is followed from picture to picture and
// read until we know which one it is, whatever its place, size or angle, and however many there are. Nothing has to be
// lined up, held still or tapped.
//
// It only thinks: scanLoop.js brings it pictures, and the tests make them up. For every picture:
//   look(t, cards)     where the finder says the cards are
//   next(n)            the cards most worth reading now, at most n
//   heard(t, reads)    what they turned out to be -> what to take: [{ kind, quad, known, ref }]
//     kind 'card'      known.best is this card, for certain
//          'photo'     take a picture of it: we can't tell by ourselves (known has the best guesses)
//          'again'     it has been taken before, and may be the same copy
//     copy             it's a copy of its own for certain, whatever else looks like it
//     ref              the same for every sight of the same card, so the outline round it can say what it's worth
import { flip, quadCentre, quadWidth } from '../../public/scan/pipeline.js';

const GONE_MS = 450; // a card may flicker out for this long and still be the same one
const AWAY_MS = 1500; // gone for longer than this, it's news when it comes back
const FRESH_MS = 1600; // how lately a card must have been read to count towards how many there are
const RECHECK_MS = 300; // how often a card we know is read again, in case another has been put on top of it
const RECHECK_MORE_MS = 120; // and how much longer for each other card in view
const SMALLEST = 96; // card width in camera pixels that's worth reading
const SHARP = 0.42; // see focus() in scripts/recognition/live.py
const SOFT = 0.16;
const ALIKE = 0.8; // vectors closer than this are of the same card
const AGREE_MS = 240; // the same answer for this long is an answer, even if it isn't a certain one
const UNCLEAR_MS = 2200; // how long to try before asking for help
const UNKNOWN_MS = 3200;
const DARK = 34;
const STEADY = 0.45; // how much of an outline's old place is kept, so that it doesn't tremble

const alike = (a, b) => {
  if (!a || !b) return 0;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
};

// The finder says roughly where a card is, for every picture; reading the card says exactly, now and then. What the second
// said about the first, measured along the card's own sides, still holds a moment later.
const along = ([a, b, c, d]) => {
  const [x, y] = [b[0] - a[0] + c[0] - d[0], b[1] - a[1] + c[1] - d[1]];
  return [x / 2, y / 2];
};
function fixFor(rough, exact) {
  const [x, y] = along(rough);
  const size = x * x + y * y;
  return rough.map((p, i) => {
    const [dx, dy] = [exact[i][0] - p[0], exact[i][1] - p[1]];
    return [(dx * x + dy * y) / size, (dy * x - dx * y) / size];
  });
}
function outline({ quad, fix }) {
  if (!fix) return quad;
  const [x, y] = along(quad);
  return quad.map((p, i) => [p[0] + fix[i][0] * x - fix[i][1] * y, p[1] + fix[i][0] * y + fix[i][1] * x]);
}

/**
 * foreign(): the cards are in a language this device can't read, so each needs its picture taken.
 * quiet(): only take cards when told to, with takeAll().
 */
export function createWatcher({ foreign = () => false, quiet = () => false } = {}) {
  let tracks = [];
  let nextId = 1;
  let nextRef = 1;
  let latest = 0; // when the last picture was taken
  let light = 128;
  let crowdAt = -Infinity; // when there was last more than one card in view
  let since = null; // since when there's been nothing in view
  // The cards taken so far: { ref, key, vector, sure, n (how many copies), seen (when last), order }
  let taken = [];
  let order = 0;

  const inView = () => tracks.filter((k) => k.seen === latest);
  const settled = (k) => k.state === 'done' || k.state === 'asked';
  // A card that has just started to look like another one is worth reading at once: it may have been covered up.
  const answered = (k) => !k.strange && (settled(k) || (quiet() && k.known?.status === 'sure'));
  const readable = (k) => k.width >= SMALLEST;

  const memoryOf = ({ key, vector, status }) => taken.find((m) => (status !== 'none' && key && m.key === key) || (!m.sure && alike(m.vector, vector) > ALIKE));
  function remember({ key, vector, status }, t) {
    const memory = { ref: nextRef++, key, vector, sure: status === 'sure', n: 1, seen: t, order: ++order };
    taken.push(memory);
    if (taken.length > 400) taken.shift();
    return memory;
  }

  function look(t, cards, brightness = 128) {
    latest = t;
    light = brightness;
    const free = new Set(tracks);
    const pairs = [];
    const seen = cards.map(({ quad, sure }) => {
      const [x, y] = quadCentre(quad);
      return { quad, sure, x, y, width: quadWidth(quad) };
    });
    for (const card of seen) {
      for (const track of tracks) {
        const far = Math.hypot(card.x - track.x - track.dx, card.y - track.y - track.dy) / Math.max(card.width, track.width);
        if (far < 0.6 && card.width / track.width < 1.6 && track.width / card.width < 1.6) pairs.push({ far, card, track });
      }
    }
    pairs.sort((a, b) => a.far - b.far);
    const matched = new Set();
    for (const { card, track } of pairs) {
      if (matched.has(card) || !free.has(track)) continue;
      matched.add(card);
      free.delete(track);
      // Where it's heading, so a moving phone doesn't mix up neighbours.
      const [dx, dy] = [card.x - track.x, card.y - track.y];
      track.last = track.shown;
      Object.assign(track, card, { dx: dx * 0.6, dy: dy * 0.6, moved: Math.hypot(dx, dy) / card.width, seen: t });
    }
    for (const card of seen) {
      if (!matched.has(card)) tracks.push({ id: nextId++, ...card, dx: 0, dy: 0, moved: 0, seen: t, born: t, state: 'new', key: null, vector: null, memory: null, turned: false, readAt: -Infinity, sureAt: -Infinity, sureTimes: 0, first: null, said: [], strange: 0, known: null, fix: null, shown: null, last: null });
    }
    tracks = tracks.filter((k) => t - k.seen <= GONE_MS);
    if (seen.length > 1) crowdAt = t;
    since = seen.length ? null : since ?? t;
    for (const track of inView()) if (track.memory && settled(track)) track.memory.seen = t;
  }

  function next(n) {
    const ready = inView().filter(readable);
    const often = RECHECK_MS + RECHECK_MORE_MS * (ready.length - 1);
    const fresh = ready.filter((k) => !answered(k)).sort((a, b) => a.readAt - b.readAt);
    const stale = ready.filter((k) => answered(k) && latest - k.readAt >= often).sort((a, b) => a.readAt - b.readAt);
    // Always leave room to check on one that's already known.
    const some = fresh.slice(0, stale.length && n > 1 ? n - 1 : n);
    return [...some, ...stale.slice(0, Math.max(0, n - some.length))].map((k) => ({ id: k.id, quad: k.turned ? flip(k.quad) : k.quad }));
  }

  const forget = (track) => Object.assign(track, { state: 'new', key: null, vector: null, memory: null, first: null, said: [], strange: 0, known: null, sureAt: -Infinity, sureTimes: 0 });

  /** A card we're certain of: is it new ('card'), one we've had ('again'), or nothing to mention? */
  function certain(track, read, t) {
    const before = track.state === 'done' && track.key === read.key;
    Object.assign(track, { state: 'done', key: read.key, vector: read.vector, known: read, strange: 0, sureTimes: before ? track.sureTimes + 1 : 1, sureAt: t });
    const memory = memoryOf(read);
    if (!memory) {
      track.memory = remember(read, t);
      return 'card';
    }
    const away = t - memory.seen;
    track.memory = memory;
    memory.seen = t;
    if (!memory.sure) Object.assign(memory, { key: read.key, vector: read.vector, sure: true });
    const copies = inView().filter((k) => k.state === 'done' && k.key === read.key && t - k.sureAt < FRESH_MS && k.sureTimes > 1).length;
    if (copies > memory.n) {
      memory.n = copies;
      return 'card';
    }
    if (before || away < AWAY_MS) return null;
    // One card at a time, and there have been others since: this is a pile, and here's another copy.
    if (memory.order < order && crowdAt < t - away) {
      memory.order = ++order;
      memory.n = 1;
      return 'card';
    }
    return 'again';
  }

  /** A card we aren't certain of: has it had its chance? */
  function helpless(track, read, t) {
    track.first ??= t;
    track.said.push({ t, key: read.key, reason: read.reason, sharp: read.sharp });
    if (track.said.length > 24) track.said.shift();
    if (!track.known || read.score >= track.known.score) track.known = read;
    const waited = t - track.first;
    // The same answer every time, for a while: however fast this phone is, three answers in a row may be of one blurred moment.
    let from = track.said.length;
    while (from > 0 && track.said[from - 1].key === read.key) from--;
    const agreed = read.key && track.said.length - from >= 3 && t - track.said[from].t >= AGREE_MS;
    const clear = read.sharp >= SHARP || (read.sharp >= SOFT && waited > UNCLEAR_MS / 2);
    if (foreign()) return track.said.length >= 2 && (clear || waited > UNCLEAR_MS);
    if (agreed && (read.reason === 'reprint' || read.reason === 'language') && clear) return true;
    if (read.status !== 'none') return waited > UNCLEAR_MS && read.sharp >= SOFT;
    // Nothing we know. It may not be a card at all, so only ask when it's plainly what the owner is showing us.
    return waited > UNKNOWN_MS && inView().length === 1 && track.sure > 0.6 && read.sharp >= SOFT;
  }

  const giving = (track, kind) => ({ kind, quad: track.turned ? flip(outline(track)) : outline(track), known: track.known, ref: track.memory?.ref });

  /** reads: [{ id, ...a verdict (public/scan/pipeline.js), score, sharp, vector }] */
  function heard(t, reads) {
    const out = [];
    for (const { id, ...read } of reads) {
      const track = tracks.find((k) => k.id === id);
      if (!track) continue;
      track.readAt = t;
      track.sharp = read.sharp;
      if (read.quad) track.fix = fixFor(track.quad, track.turned ? flip(read.quad) : read.quad);
      // Perhaps the finder had it upside down.
      if (read.status === 'none') track.turned = !track.turned;
      if (track.vector) {
        const same = (read.key && read.key === track.key) || alike(read.vector, track.vector) > ALIKE;
        if (same) track.strange = 0;
        else if (read.status === 'sure') forget(track);
        // Another card may have been put on top. But a blurred look at the same one can seem different too, so make sure.
        else if (++track.strange >= 3 && read.sharp >= SOFT) forget(track);
        else continue;
        if (same && (read.status !== 'sure' || track.state === 'asked')) continue;
      }
      if (quiet()) {
        if (!track.known || read.status === 'sure' || (track.known.status !== 'sure' && read.score >= track.known.score)) track.known = read;
        if (read.status === 'sure') Object.assign(track, { key: read.key, vector: read.vector, memory: track.memory ?? memoryOf(read) ?? null });
        continue;
      }
      if (read.status === 'sure' && !foreign()) {
        const kind = certain(track, read, t);
        if (kind) out.push(giving(track, kind));
      } else if (helpless(track, read, t)) {
        const memory = memoryOf(track.known);
        const away = memory ? t - memory.seen : Infinity;
        Object.assign(track, { state: 'asked', key: track.known.key, vector: read.vector });
        track.memory = memory ?? remember({ key: track.known.key, vector: read.vector, status: 'check' }, t);
        track.memory.seen = t;
        const copies = inView().filter((k) => k.state === 'asked' && k.memory === track.memory).length;
        if (!memory) out.push(giving(track, 'photo'));
        else if (copies > memory.n) {
          memory.n = copies;
          out.push({ ...giving(track, 'photo'), copy: true });
        } else if (away > AWAY_MS) out.push(giving(track, 'again'));
      }
    }
    return out;
  }

  /** The owner pressed the button. Takes the cards in view that haven't been taken; if they all have, says so. */
  function takeAll(t) {
    const cards = inView();
    const had = (k) => settled(k) || Boolean(k.known && memoryOf(k.known));
    let fresh = cards.filter((k) => !had(k));
    // One card by itself that's been seen before, but not just now, is the next in a pile.
    if (!fresh.length && cards.length === 1 && !settled(cards[0])) fresh = cards;
    for (const track of cards) {
      if (settled(track)) continue;
      const read = track.known ?? { key: null, vector: null, status: 'none' };
      const sure = read.status === 'sure' && !foreign();
      const memory = memoryOf(read) ?? remember(read, t);
      memory.seen = t;
      Object.assign(track, { state: sure ? 'done' : 'asked', key: read.key, vector: read.vector, readAt: t, sureAt: t, sureTimes: 1, memory });
    }
    for (const { memory } of fresh) memory.n = Math.max(memory.n, cards.filter((k) => k.memory === memory).length);
    return fresh.length ? fresh.map((k) => ({ ...giving(k, k.state === 'done' ? 'card' : 'photo'), copy: true })) : cards.map((k) => giving(k, 'again'));
  }

  /** What to tell the owner: 'search' | 'dark' | 'closer' | 'still' | 'reading' | 'next' */
  function status() {
    const cards = inView();
    if (!cards.length) return light < DARK ? 'dark' : tracks.length ? 'reading' : 'search';
    const open = cards.filter((k) => !settled(k));
    if (!open.length) return 'next';
    if (open.every((k) => !readable(k))) return 'closer';
    const slow = open.filter((k) => k.first && latest - k.first > 900);
    if (slow.length && slow.every((k) => k.sharp < SOFT * 1.5)) return light < DARK * 1.4 ? 'dark' : 'still';
    return 'reading';
  }

  return {
    look,
    next,
    heard,
    takeAll,
    status,
    /** The cards in view, to draw an outline round: [{ id, quad, state: 'new' | 'done' | 'asked', ref }] */
    marks: () =>
      tracks
        .filter((k) => latest - k.seen < GONE_MS / 2)
        .map((k) => {
          const now = outline(k);
          // One that's hardly moving is held steadier.
          const keep = k.last && k.moved < 0.12 ? STEADY : 0;
          k.shown = keep ? now.map((p, i) => [p[0] + (k.last[i][0] - p[0]) * keep, p[1] + (k.last[i][1] - p[1]) * keep]) : now;
          // While it looks like another card, the last one's price doesn't belong on it.
          return { id: k.id, quad: k.shown, ...(k.strange ? { state: 'new', ref: null } : { state: k.state, ref: k.memory?.ref ?? null }) };
        }),
    /** The camera has been off. Cards already taken aren't taken again when it comes back. */
    pause() {
      tracks = [];
      since = null;
    },
    /** Take these cards once more, as if they'd never been seen. */
    again(refs) {
      const those = taken.filter((m) => refs.includes(m.ref));
      tracks.filter((k) => those.includes(k.memory)).forEach(forget);
      taken = taken.filter((m) => !those.includes(m));
    },
    /** How long there's been nothing to see. */
    idle: (t) => (since == null ? 0 : t - since),
  };
}
