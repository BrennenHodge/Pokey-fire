// Card finding and focus scoring for auto-capture. Pure functions over a grayscale
// pixel array, so the same code runs on the web camera and on native photo samples.

export const CARD_ASPECT = 63 / 88; // width / height of a standard trading card

/** The guide frame inside a viewfinder of the given size; share is its width relative to the viewfinder. */
export function guideRect(w, h, share = 0.64) {
  let gw = w * share;
  let gh = gw / CARD_ASPECT;
  if (gh > h * 0.86) {
    gh = h * 0.86;
    gw = gh * CARD_ASPECT;
  }
  return { x: (w - gw) / 2, y: (h - gh) / 2, w: gw, h: gh };
}

/** Part of a source image (sw x sh) that a viewfinder (bw x bh) shows with object-fit: cover. */
export function visibleRect(bw, bh, sw, sh) {
  const scale = Math.max(bw / sw, bh / sh);
  const w = bw / scale;
  const h = bh / scale;
  return { x: (sw - w) / 2, y: (sh - h) / 2, w, h };
}

/** RGBA bytes to luma. */
export function toGray(rgba, w, h, out = new Float32Array(w * h)) {
  for (let i = 0, p = 0; i < w * h; i++, p += 4) out[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  return out;
}

function median(values) {
  const a = Array.from(values).sort((x, y) => x - y);
  return a.length ? a[a.length >> 1] : 0;
}

// Local maxima of a 1-D profile inside [from, to], strongest first.
function peaks(profile, from, to, min, keep = 3) {
  const out = [];
  const a = Math.max(2, Math.floor(from));
  const b = Math.min(profile.length - 3, Math.ceil(to));
  for (let i = a; i <= b; i++) {
    const v = profile[i];
    if (v < min) continue;
    if (v >= profile[i - 1] && v >= profile[i + 1] && v >= profile[i - 2] && v >= profile[i + 2]) out.push({ at: i, score: v });
  }
  return out.sort((p, q) => q.score - p.score).slice(0, keep);
}

/**
 * Look for a card-shaped rectangle in or near the guide frame.
 * gray: luma, w x h (a small copy of what the viewfinder shows); guide: guideRect(w, h).
 * Returns { box: {x, y, w, h}, strength } in the same pixel space, or null.
 */
export function findCard(gray, w, h, guide) {
  // Mean edge strength per column (vertical edges) over the middle of the guide's height,
  // and per row (horizontal edges) over the middle of its width. A card side shows up as a peak.
  const cols = new Float32Array(w);
  const rows = new Float32Array(h);
  const y0 = Math.round(guide.y + guide.h * 0.3);
  const y1 = Math.round(guide.y + guide.h * 0.7);
  const x0 = Math.round(guide.x + guide.w * 0.3);
  const x1 = Math.round(guide.x + guide.w * 0.7);
  for (let y = y0; y < y1; y++) {
    const r = y * w;
    for (let x = 1; x < w - 1; x++) cols[x] += Math.abs(gray[r + x + 1] - gray[r + x - 1]);
  }
  for (let x = 1; x < w - 1; x++) cols[x] /= y1 - y0;
  for (let y = 1; y < h - 1; y++) {
    let sum = 0;
    for (let x = x0; x < x1; x++) sum += Math.abs(gray[(y + 1) * w + x] - gray[(y - 1) * w + x]);
    rows[y] = sum / (x1 - x0);
  }

  const minCol = Math.max(9, median(cols) * 2.2);
  const minRow = Math.max(9, median(rows) * 2.2);
  const left = peaks(cols, guide.x - guide.w * 0.1, guide.x + guide.w * 0.32, minCol);
  const right = peaks(cols, guide.x + guide.w * 0.68, guide.x + guide.w * 1.1, minCol);
  const top = peaks(rows, guide.y - guide.h * 0.1, guide.y + guide.h * 0.32, minRow);
  const bottom = peaks(rows, guide.y + guide.h * 0.68, guide.y + guide.h * 1.1, minRow);

  let best = null;
  const cx = guide.x + guide.w / 2;
  const cy = guide.y + guide.h / 2;
  for (const L of left) for (const R of right) for (const T of top) for (const B of bottom) {
    const bw = R.at - L.at;
    const bh = B.at - T.at;
    if (bw < guide.w * 0.45 || bh < guide.h * 0.45) continue;
    const aspect = bw / bh;
    if (Math.abs(aspect - CARD_ASPECT) > 0.07) continue;
    if (Math.abs(L.at + bw / 2 - cx) > guide.w * 0.15 || Math.abs(T.at + bh / 2 - cy) > guide.h * 0.15) continue;
    const edges = L.score / minCol + R.score / minCol + T.score / minRow + B.score / minRow;
    // Prefer the outer outline (bigger box) over inner lines such as the art window.
    const score = edges * (1 + (bw * bh) / (guide.w * guide.h)) * (1 - Math.abs(aspect - CARD_ASPECT) * 4);
    if (!best || score > best.score) best = { score, box: { x: L.at, y: T.at, w: bw, h: bh }, strength: edges / 4 };
  }
  return best && { box: best.box, strength: best.strength };
}

const EDGE_MIN = 8; // luma change per pixel that counts as an edge rather than noise

/**
 * Focus score for a grayscale patch: Laplacian energy relative to gradient energy, so
 * contrast and brightness cancel out. Camera noise looks like detail to a Laplacian, so the
 * patch is smoothed first and only pixels on real edges count. Roughly 1+ is sharp, under
 * 0.5 is visibly blurred.
 */
export function sharpness(gray, w, h) {
  const g = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      g[i] = (4 * gray[i] + 2 * (gray[i - 1] + gray[i + 1] + gray[i - w] + gray[i + w]) + gray[i - w - 1] + gray[i - w + 1] + gray[i + w - 1] + gray[i + w + 1]) / 16;
    }
  }
  let lap = 0;
  let grad = 0;
  let n = 0;
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      const gx = (g[i + 1] - g[i - 1]) / 2;
      const gy = (g[i + w] - g[i - w]) / 2;
      const m = gx * gx + gy * gy;
      if (m < EDGE_MIN * EDGE_MIN) continue;
      const l = g[i - 1] + g[i + 1] + g[i - w] + g[i + w] - 4 * g[i];
      lap += l * l;
      grad += m;
      n++;
    }
  }
  return n > w * h * 0.01 ? lap / grad : 0;
}

/** Mean absolute difference between two frames inside a rectangle (0-255 scale). */
export function motion(a, b, w, rect) {
  if (!a || !b) return Infinity;
  let sum = 0;
  let n = 0;
  const x0 = Math.max(0, Math.round(rect.x));
  const y0 = Math.max(0, Math.round(rect.y));
  for (let y = y0; y < Math.round(rect.y + rect.h); y += 2) {
    for (let x = x0; x < Math.round(rect.x + rect.w); x += 2) {
      const i = y * w + x;
      if (i >= a.length) continue;
      sum += Math.abs(a[i] - b[i]);
      n++;
    }
  }
  return n ? sum / n : Infinity;
}

// Focus thresholds, tuned on card images with simulated defocus and camera noise.
const SHARP_GOOD = 0.45;
const SHARP_OK = 0.2; // accepted after a long steady hold, for cameras that can't do better
const MOTION_MAX = 10;
const MIN_CARD_PX = 300; // card width in camera pixels; below this the small print is unreadable

/** Smallest card width worth capturing, relaxed for low-resolution cameras. */
export const minCardPx = (guidePx) => Math.min(MIN_CARD_PX, guidePx * 0.8);

/**
 * Decides when to take the picture. Feed it one analysis per frame; it returns
 * { status, ready } where status is a key of STATUS_TEXT.
 * stableTicks: steady frames needed; patience: steady frames before settling for SHARP_OK.
 */
export function createAutoCapture({ stableTicks = 4, patience = 18 } = {}) {
  let streak = 0;
  let best = 0;
  let last = null;
  let lastSharp = 0;
  return {
    step({ box, move, sharp, cardPx, minPx, frameW }) {
      const prev = last;
      last = box;
      const restart = (status) => {
        streak = 0;
        best = 0;
        return { status, ready: false };
      };
      if (!box) return restart('search');
      if (cardPx < minPx) return restart('closer');
      const jump = prev ? Math.max(Math.abs(box.x - prev.x), Math.abs(box.y - prev.y), Math.abs(box.x + box.w - prev.x - prev.w), Math.abs(box.y + box.h - prev.y - prev.h)) : 0;
      if (move > MOTION_MAX || jump > frameW * 0.05) return restart('steady');
      streak++;
      best = Math.max(best, sharp);
      // Wait for focus to stop improving, so a hunting autofocus isn't caught halfway.
      const settled = sharp >= SHARP_GOOD * 2 || (sharp >= best * 0.9 && sharp <= lastSharp * 1.15);
      lastSharp = sharp;
      const ready = streak >= stableTicks && settled && (sharp >= SHARP_GOOD || (streak >= patience && sharp >= SHARP_OK));
      return { status: ready ? 'capture' : sharp >= SHARP_GOOD ? 'steady' : 'focus', ready };
    },
  };
}

/** Grow a rectangle by a share of its size and clamp it to an image; whole pixels. */
export function padRect(r, pad, maxW, maxH) {
  const x = Math.max(0, Math.round(r.x - r.w * pad));
  const y = Math.max(0, Math.round(r.y - r.h * pad));
  return { x, y, w: Math.min(maxW, Math.round(r.x + r.w * (1 + pad))) - x, h: Math.min(maxH, Math.round(r.y + r.h * (1 + pad))) - y };
}

export const STATUS_TEXT = {
  search: 'Fit the card inside the frame',
  closer: 'Move a little closer',
  steady: 'Hold still…',
  focus: 'Focusing… try moving the card back a little',
  capture: 'Got it',
};
