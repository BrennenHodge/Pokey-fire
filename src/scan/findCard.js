// Finds a trading card in a small grey picture. Pure arithmetic, a few milliseconds on a phone.
// Each side of the card is a long straight line, maybe faint and a little tilted. Every edge pixel votes
// for the lines it could be part of; four lines that make a card shape are then checked along their whole length.

export const CARD_ASPECT = 63 / 88; // width / height of a standard trading card

const SLOPES = 17;
const SLOPE_STEP = 0.03;
const SLOPE_MID = (SLOPES - 1) / 2; // 0.24 either way, about 13 degrees
const EDGE = 5; // luma change that counts as an edge rather than noise
const FAINT = 14; // an edge this strong counts half as much as the strongest, so a faint outline still adds up
const LINES = 6; // candidates kept for each side
const SHAPES = 60; // card shapes checked closely
const SAMPLES = 36; // points checked along each side
const COVER = 0.84; // share of the outline that must be on an edge, and of any one side
const SIDE_COVER = 0.5;
// How consistently the card is lighter (or darker) than what's around it, along each side. This is what tells a card
// from a busy background, where lines up any which way.
const ONE_SIDED = 0.55;

const slopeOf = (bin) => (bin - SLOPE_MID) * SLOPE_STEP;

/** RGBA bytes to luma. */
export function toGray(rgba, w, h, out = new Float32Array(w * h)) {
  for (let i = 0, p = 0; i < w * h; i++, p += 4) out[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  return out;
}

// Work space, kept between frames so a live camera doesn't create garbage.
let room = null;
function workspace(w, h) {
  if (room?.w !== w || room.h !== h) {
    room = { w, h, gx: new Float32Array(w * h), gy: new Float32Array(w * h), across: new Float32Array(SLOPES * w), down: new Float32Array(SLOPES * h) };
  }
  return room;
}

function gradients(gray, { w, h, gx, gy }) {
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
      const a = gray[i - w - 1];
      const b = gray[i - w + 1];
      const c = gray[i + w - 1];
      const d = gray[i + w + 1];
      gx[i] = (3 * (b - a + d - c) + 10 * (gray[i + 1] - gray[i - 1])) / 16;
      gy[i] = (3 * (c - a + d - b) + 10 * (gray[i + w] - gray[i - w])) / 16;
    }
  }
}

/** Adds one pixel's votes for the near-vertical (or, swapped, near-horizontal) lines through it. */
function vote(votes, size, along, across, at, off) {
  const strong = Math.abs(across);
  if (strong < EDGE) return;
  const tilt = -along / across;
  if (tilt > 0.5 || tilt < -0.5) return;
  const weight = strong / (strong + FAINT);
  const mid = tilt / SLOPE_STEP + SLOPE_MID;
  const from = Math.max(0, Math.round(mid - 4));
  const to = Math.min(SLOPES - 1, Math.round(mid + 4));
  for (let s = from; s <= to; s++) {
    const p = at - slopeOf(s) * off;
    const k = Math.floor(p);
    if (k < 0 || k >= size - 1) continue;
    const f = p - k;
    votes[s * size + k] += weight * (1 - f);
    votes[s * size + k + 1] += weight * f;
  }
}

/** The strongest lines between two positions: [{ at, slope, votes }]. */
function strongest(votes, size, from, to, least) {
  const lo = Math.max(2, Math.floor(from));
  const hi = Math.min(size - 3, Math.ceil(to));
  const found = [];
  for (let s = 0; s < SLOPES; s++) {
    for (let k = lo; k <= hi; k++) {
      const v = votes[s * size + k] + 0.6 * (votes[s * size + k - 1] + votes[s * size + k + 1]);
      if (v >= least) found.push({ at: k, slope: slopeOf(s), votes: v });
    }
  }
  found.sort((a, b) => b.votes - a.votes);
  const kept = [];
  for (const line of found) {
    if (kept.some((o) => Math.abs(o.at - line.at) <= 3)) continue;
    kept.push(line);
    if (kept.length === LINES) break;
  }
  return kept;
}

// Where a near-vertical line x = v.at + v.slope (y - cy) meets a near-horizontal one y = u.at + u.slope (x - cx).
function meet(v, u, cx, cy) {
  const y = (u.at + u.slope * (v.at - v.slope * cy - cx)) / (1 - u.slope * v.slope);
  return [v.at + v.slope * (y - cy), y];
}

/** How well the line from a to b follows an edge. All three are 0..1. */
function sideSupport({ w, h, gx, gy }, [ax, ay], [bx, by]) {
  const length = Math.hypot(bx - ax, by - ay);
  const nx = (by - ay) / length;
  const ny = -(bx - ax) / length;
  let hits = 0;
  let sum = 0;
  let sign = 0;
  for (let k = 0; k < SAMPLES; k++) {
    const t = 0.07 + (0.86 * k) / (SAMPLES - 1);
    const px = ax + (bx - ax) * t;
    const py = ay + (by - ay) * t;
    let best = 0;
    for (let o = -2; o <= 2; o++) {
      const x = Math.round(px + nx * o);
      const y = Math.round(py + ny * o);
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
      const i = y * w + x;
      const g = gx[i] * nx + gy[i] * ny;
      if (Math.abs(g) > Math.abs(best)) best = g;
    }
    const strong = Math.abs(best);
    if (strong >= EDGE) {
      hits++;
      sign += best > 0 ? 1 : -1;
    }
    sum += strong / (strong + FAINT);
  }
  return { cover: hits / SAMPLES, strength: sum / SAMPLES, oneSided: hits ? Math.abs(sign) / hits : 0 };
}

// How card-like a size is. Bigger is better: the outer outline, not the lines inside it such as the picture's frame.
function fit(w, h, guide) {
  const size = Math.sqrt((w * h) / (guide.w * guide.h));
  return (0.5 + 0.5 * size) * (1 - 3 * Math.abs(w / h - CARD_ASPECT));
}

/**
 * Looks for a card in or near the guide frame.
 * gray: luma, w x h; guide: where a card is expected, { x, y, w, h } in the same pixels.
 * Returns { quad: [[x, y] x4, clockwise from the top left], box, score }, or null.
 */
export function findCard(gray, w, h, guide) {
  const ws = workspace(w, h);
  const cx = guide.x + guide.w / 2;
  const cy = guide.y + guide.h / 2;
  gradients(gray, ws);
  ws.across.fill(0);
  ws.down.fill(0);
  const x0 = Math.max(1, Math.floor(guide.x - guide.w * 0.16));
  const x1 = Math.min(w - 2, Math.ceil(guide.x + guide.w * 1.16));
  const y0 = Math.max(1, Math.floor(guide.y - guide.h * 0.16));
  const y1 = Math.min(h - 2, Math.ceil(guide.y + guide.h * 1.16));
  // Left and right sides don't cross the middle, so nothing there needs to vote for them; likewise top and bottom.
  const inLeft = guide.x + guide.w * 0.36;
  const inRight = guide.x + guide.w * 0.64;
  const inTop = guide.y + guide.h * 0.36;
  const inBottom = guide.y + guide.h * 0.64;
  for (let y = y0; y <= y1; y++) {
    const r = y * w;
    for (let x = x0; x <= x1; x++) {
      const gx = ws.gx[r + x];
      const gy = ws.gy[r + x];
      if (x < inLeft || x > inRight) vote(ws.across, w, gy, gx, x, y - cy);
      if (y < inTop || y > inBottom) vote(ws.down, h, gx, gy, y, x - cx);
    }
  }

  const lefts = strongest(ws.across, w, x0, guide.x + guide.w * 0.32, guide.h * 0.16);
  const rights = strongest(ws.across, w, guide.x + guide.w * 0.68, x1, guide.h * 0.16);
  const tops = strongest(ws.down, h, y0, guide.y + guide.h * 0.32, guide.w * 0.16);
  const bottoms = strongest(ws.down, h, guide.y + guide.h * 0.68, y1, guide.w * 0.16);

  const shapes = [];
  for (const L of lefts) for (const R of rights) {
    const cardW = R.at - L.at;
    if (cardW < guide.w * 0.5 || Math.abs(L.slope - R.slope) > 0.13 || Math.abs((L.at + R.at) / 2 - cx) > guide.w * 0.2) continue;
    const lean = (L.slope + R.slope) / 2;
    for (const T of tops) for (const B of bottoms) {
      const cardH = B.at - T.at;
      const aspect = cardW / cardH;
      if (aspect < CARD_ASPECT - 0.085 || aspect > CARD_ASPECT + 0.085) continue;
      if (Math.abs(T.slope - B.slope) > 0.13 || Math.abs(lean + (T.slope + B.slope) / 2) > 0.1) continue;
      if (Math.abs((T.at + B.at) / 2 - cy) > guide.h * 0.2) continue;
      shapes.push({ L, R, T, B, score: ((L.votes + R.votes) / cardH + (T.votes + B.votes) / cardW) * fit(cardW, cardH, guide) });
    }
  }
  shapes.sort((a, b) => b.score - a.score);

  let best = null;
  for (const { L, R, T, B } of shapes.slice(0, SHAPES)) {
    const quad = [meet(L, T, cx, cy), meet(R, T, cx, cy), meet(R, B, cx, cy), meet(L, B, cx, cy)];
    const sides = quad.map((p, i) => sideSupport(ws, p, quad[(i + 1) % 4]));
    const mean = (key) => sides.reduce((sum, side) => sum + side[key], 0) / 4;
    const cover = mean('cover');
    const oneSided = mean('oneSided');
    if (cover < COVER || oneSided < ONE_SIDED || sides.some((side) => side.cover < SIDE_COVER)) continue;
    const score = (cover + oneSided + mean('strength')) * fit(R.at - L.at, B.at - T.at, guide);
    if (score > (best?.score ?? 0)) best = { score, quad };
  }
  return best && { ...best, box: boxOf(best.quad) };
}

/** The upright rectangle around four corners. */
export function boxOf(quad) {
  const xs = quad.map((p) => p[0]);
  const ys = quad.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export const quadOf = ({ x, y, w, h }) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

const PHOTO_GUIDES = [0.92, 0.74, 0.56];

/** Looks for a card anywhere around the middle of a photo, large or small. */
export function findCardInPhoto(gray, w, h) {
  let best = null;
  for (const share of PHOTO_GUIDES) {
    const gw = Math.min(w, h * CARD_ASPECT) * share;
    const gh = gw / CARD_ASPECT;
    const found = findCard(gray, w, h, { x: (w - gw) / 2, y: (h - gh) / 2, w: gw, h: gh });
    // Scores are relative to the guide, so scale them: a whole card beats a picture frame inside it.
    if (found && found.score * share > (best?.score ?? 0)) best = { ...found, score: found.score * share };
  }
  return best;
}
