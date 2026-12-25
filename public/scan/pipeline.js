// The arithmetic around the scanner's models: which way up a camera picture is, where the cards are in it, and what the
// models' answers add up to. Working on the pixels themselves is done inside the models (scripts/recognition/live.py),
// because JavaScript is far too slow for that in the phone apps.
// Everywhere, a quad is a card's four corners, [[x, y] x4], clockwise from the card's own top left.

const PIXELS = 320 * 416; // how big a picture the finder looks at, whatever its shape
const FIND = 0.4; // how sure the finder has to be
const SMALLEST = 13; // a card's width in the finder's picture; below this it's a guess

/** The size of a picture once it's the right way up. frame.turn: degrees clockwise that takes. */
export const uprightSize = ({ width, height, turn = 0 }) => (turn % 180 ? { w: height, h: width } : { w: width, h: height });

/** [a, b, c, d, e, f]: a place in the upright picture (x, y) is at (ax + by + c, dx + ey + f) in the camera's own. */
export function toCamera({ width, height, turn = 0 }) {
  return { 0: [1, 0, 0, 0, 1, 0], 90: [0, 1, 0, -1, 0, height], 180: [-1, 0, width, 0, -1, height], 270: [0, -1, width, 1, 0, 0] }[turn];
}

export const place = ([a, b, c, d, e, f], [x, y]) => [a * x + b * y + c, d * x + e * y + f];

/** The other way round. */
export function fromCamera(frame) {
  const [a, b, c, d, e, f] = toCamera(frame); // only ever a turn, so its inverse is its transpose
  return [a, d, -(a * c + d * f), b, e, -(b * c + e * f)];
}

/**
 * How the finder looks at part of a picture. view: { x, y, w, h } in the upright picture.
 * -> { w, h (its input's size), k (picture pixels to one of its), x, y (its top left in the picture) }
 */
export function finderView(view) {
  const round = (n) => Math.max(96, Math.min(640, Math.round(n / 32) * 32));
  const w = round(Math.sqrt((PIXELS * view.w) / view.h));
  const h = round(Math.sqrt((PIXELS * view.h) / view.w));
  const k = Math.max(view.w / w, view.h / h);
  return { w, h, k, x: view.x + (view.w - w * k) / 2, y: view.y + (view.h - h * k) / 2 };
}

const side = (quad, a, b) => Math.hypot(quad[a][0] - quad[b][0], quad[a][1] - quad[b][1]);
export const quadWidth = (quad) => (side(quad, 0, 1) + side(quad, 2, 3)) / 2;
export const quadHeight = (quad) => (side(quad, 1, 2) + side(quad, 3, 0)) / 2;
export const quadCentre = (quad) => [quad.reduce((n, p) => n + p[0], 0) / 4, quad.reduce((n, p) => n + p[1], 0) / 4];

/** False when four corners don't make a plausible card: crossed, folded, mirrored or far too long. */
export function isCardShaped(quad) {
  for (let i = 0; i < 4; i++) {
    const [a, b, c] = [quad[i], quad[(i + 1) % 4], quad[(i + 2) % 4]];
    if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) <= 0) return false;
  }
  const shape = quadWidth(quad) / quadHeight(quad);
  return shape > 0.4 && shape < 1.25;
}

/** The same card seen upside down. */
export const flip = ([a, b, c, d]) => [c, d, a, b];

/** The finder's answer as cards, best first: [{ quad (in the upright picture), sure: 0..1 }]. */
export function cardsIn(heat, corners, rows, columns, { stride, unit }, look) {
  const cells = rows * columns;
  const spots = [];
  for (let i = 0; i < cells; i++) if (heat[i] >= FIND) spots.push(i);
  spots.sort((a, b) => heat[b] - heat[a]);
  const cards = [];
  for (const i of spots) {
    const cx = ((i % columns) + 0.5) * stride;
    const cy = (Math.floor(i / columns) + 0.5) * stride;
    const quad = [0, 1, 2, 3].map((n) => [look.x + (cx + corners[2 * n * cells + i] * unit) * look.k, look.y + (cy + corners[(2 * n + 1) * cells + i] * unit) * look.k]);
    const width = quadWidth(quad);
    if (width < SMALLEST * look.k || !isCardShaped(quad)) continue;
    const [x, y] = quadCentre(quad);
    // Two answers for one card: the first is the surer one.
    if (cards.some((c) => Math.hypot(c.x - x, c.y - y) < Math.min(c.width, width) * 0.4)) continue;
    cards.push({ quad, sure: heat[i], x, y, width });
  }
  return cards.map(({ quad, sure }) => ({ quad, sure }));
}

/** What the reader needs to know about the cards: { ids, twins, unsure } from cards.json. */
export function buildIndex({ ids, twins, unsure }) {
  const family = new Map();
  for (const list of twins) for (const i of list) family.set(i, new Set(list));
  return { ids, family, unsure: new Set(unsure) };
}

/**
 * The reader's answer for one card, as a verdict: { status, reason, english, best, candidates, key }, as
 * src/scan/recognizer.web.js describes. key: the same for cards that look alike, to tell whether it's still the same one.
 * cards, scores: the closest cards, best first. same: how alike the wording is. english: how much it looks like English.
 */
export function verdict(index, { cards, scores, same, english }, t) {
  const [best] = cards;
  const family = index.family.get(best);
  const rival = cards.findIndex((c) => c !== best && !family?.has(c));
  const lead = scores[0] - (rival < 0 ? 0 : scores[rival]);
  const alone = !family && !index.unsure.has(best);
  const known = scores[0] >= t.score && lead >= t.lead;
  const inEnglish = english >= t.english;
  const worded = inEnglish && same >= t.wording;
  const candidates = cards.slice(0, 5).map((c, i) => ({ cardId: index.ids[c], score: Math.round(scores[i] * 1000) / 1000 }));
  const key = index.ids[family ? Math.min(...family) : best];
  if (scores[0] < t.none) return { status: 'none', reason: 'unknown', english: false, best: null, candidates: [], key: null };
  if (known && alone && worded) return { status: 'sure', reason: null, english: true, best: candidates[0], candidates, key };
  const reason = known && !worded ? 'language' : known ? 'reprint' : 'unclear';
  return { status: 'check', reason, english: known && alone ? worded : inEnglish, best: candidates[0], candidates, key };
}
