// Straightens the photographed card and turns the recognition model's answer into a verdict.
// scripts/recognition/pipeline.py is the same thing in Python (the models were trained with it), so change both together.

const GREY = 128;

/** The picture and its repeated halvings, so shrinking never skips pixels. image: {data: RGBA bytes, width, height}. */
export function pyramid({ data, width, height }) {
  const levels = [{ data, w: width, h: height }];
  while (levels.length < 5) {
    const { data: from, w, h } = levels[levels.length - 1];
    if (Math.min(w, h) < 64) break;
    const hw = w >> 1;
    const hh = h >> 1;
    const to = new Uint8ClampedArray(hw * hh * 4);
    for (let y = 0; y < hh; y++) {
      let a = 2 * y * w * 4;
      let b = a + w * 4;
      let o = y * hw * 4;
      for (let x = 0; x < hw; x++, a += 8, b += 8, o += 4) {
        for (let c = 0; c < 3; c++) to[o + c] = (from[a + c] + from[a + 4 + c] + from[b + c] + from[b + 4 + c] + 2) >> 2;
      }
    }
    levels.push({ data: to, w: hw, h: hh });
  }
  return levels;
}

/**
 * Draw w x h pixels into out (a [3, height, w] float tensor, starting at row `top`), where the 3x3 matrix m (row by
 * row) takes output pixels to picture pixels. fill: colour for places outside the picture (otherwise its edge is stretched).
 */
export function sample(levels, m, w, h, { out = new Float32Array(3 * w * h), height = h, top = 0, fill = null } = {}) {
  const at = (x, y) => {
    const d = m[6] * x + m[7] * y + m[8];
    return [(m[0] * x + m[1] * y + m[2]) / d, (m[3] * x + m[4] * y + m[5]) / d];
  };
  // Picture pixels per output pixel, measured across the middle, decides how small a copy to read from.
  const cx = (w >> 1) + 0.5;
  const cy = (h >> 1) + 0.5;
  const [l, r, t, b] = [at(0.5, cy), at(w - 0.5, cy), at(cx, 0.5), at(cx, h - 0.5)];
  const step = (Math.hypot(r[0] - l[0], r[1] - l[1]) / (w - 1) + Math.hypot(b[0] - t[0], b[1] - t[1]) / (h - 1)) / 2;
  const k = Math.min(levels.length - 1, Math.max(0, Math.floor(Math.log2(Math.max(step, 1e-6)) + 0.4)));
  const { data, w: sw, h: sh } = levels[k];
  const full = levels[0];
  const s = 1 / (1 << k);
  const plane = w * height;
  for (let y = 0; y < h; y++) {
    let o = (top + y) * w;
    const py = y + 0.5;
    for (let x = 0; x < w; x++, o++) {
      const px = x + 0.5;
      const d = 1 / (m[6] * px + m[7] * py + m[8]);
      const u = (m[0] * px + m[1] * py + m[2]) * d;
      const v = (m[3] * px + m[4] * py + m[5]) * d;
      if (fill !== null && (u < 0 || v < 0 || u >= full.w || v >= full.h)) {
        out[o] = out[o + plane] = out[o + 2 * plane] = fill;
        continue;
      }
      const fx = Math.min(sw - 1, Math.max(0, u * s - 0.5));
      const fy = Math.min(sh - 1, Math.max(0, v * s - 0.5));
      const x0 = fx | 0;
      const y0 = fy | 0;
      const ax = fx - x0;
      const ay = fy - y0;
      const p = (y0 * sw + x0) * 4;
      const right = x0 < sw - 1 ? 4 : 0;
      const down = y0 < sh - 1 ? sw * 4 : 0;
      const a = (1 - ax) * (1 - ay);
      const bb = ax * (1 - ay);
      const c = (1 - ax) * ay;
      const e = ax * ay;
      out[o] = a * data[p] + bb * data[p + right] + c * data[p + down] + e * data[p + right + down];
      out[o + plane] = a * data[p + 1] + bb * data[p + right + 1] + c * data[p + down + 1] + e * data[p + right + down + 1];
      out[o + 2 * plane] = a * data[p + 2] + bb * data[p + right + 2] + c * data[p + down + 2] + e * data[p + right + down + 2];
    }
  }
  return out;
}

const times = (a, b) => {
  const out = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[j + 3] + a[i * 3 + 2] * b[j + 6];
  return out;
};

/** Matrix that fits the whole picture into the corner finder's input: stretched if it is about card-shaped. */
export function wholeMatrix({ w, h }, outW, outH) {
  let sx = w / outW;
  let sy = h / outH;
  if (w / h <= 0.55 || w / h >= 0.95) sx = sy = Math.max(sx, sy);
  return [sx, 0, w / 2 - (sx * outW) / 2, 0, sy, h / 2 - (sy * outH) / 2, 0, 0, 1];
}

/** The corner finder's eight numbers (-1..1, clockwise from the card's top left) as picture pixels. */
export function quadInPicture(corners, m, outW, outH) {
  return [0, 1, 2, 3].map((i) => {
    const x = ((corners[i * 2] + 1) * outW) / 2;
    const y = ((corners[i * 2 + 1] + 1) * outH) / 2;
    return [m[0] * x + m[2], m[4] * y + m[5]];
  });
}

function squareToQuad([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const dy3 = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / det;
  const h = (dx1 * dy3 - dx3 * dy1) / det;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
}

/** Matrix from the straightened card's pixels to picture pixels. */
export const cardMatrix = (quad, w, h, margin) => times(squareToQuad(quad), [(1 + margin) / w, 0, -margin / 2, 0, (1 + margin) / h, -margin / 2, 0, 0, 1]);

/** False when the four corners don't make a plausible card: crossed, folded, tiny or far too long. */
export function isCardShaped(quad) {
  const side = (a, b) => Math.hypot(quad[a][0] - quad[b][0], quad[a][1] - quad[b][1]);
  for (let i = 0; i < 4; i++) {
    const [a, b, c] = [quad[i], quad[(i + 1) % 4], quad[(i + 2) % 4]];
    if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) <= 0) return false;
  }
  const w = (side(0, 1) + side(2, 3)) / 2;
  const h = (side(1, 2) + side(3, 0)) / 2;
  return w > 40 && w / h > 0.45 && w / h < 1.05;
}

/** The same card seen upside down. */
export const flip = ([a, b, c, d]) => [c, d, a, b];

export const wholeInput = (levels, m, w, h) => sample(levels, m, w, h, { fill: GREY });

/** The name strip and the text box, stacked, for the wording check. rows: [[from, to], ...] of a w x h card. */
export function textStrips(levels, quad, { w, h, rows }, margin) {
  const m = cardMatrix(quad, w, h, margin);
  const height = rows.reduce((n, [a, b]) => n + b - a, 0);
  const out = new Float32Array(3 * w * height);
  let top = 0;
  for (const [a, b] of rows) {
    sample(levels, times(m, [1, 0, 0, 0, 1, a, 0, 0, 1]), w, b - a, { out, height, top });
    top += b - a;
  }
  return out;
}

/** Reference vectors, one signed byte per number, with 1/length so a dot product gives the cosine. */
export function buildIndex(bytes, dim, { ids, twins, unsure }) {
  const vectors = new Int8Array(bytes);
  const n = vectors.length / dim;
  if (n !== ids.length) throw new Error('The card index is damaged.');
  const inv = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let j = i * dim; j < (i + 1) * dim; j++) sum += vectors[j] * vectors[j];
    inv[i] = 1 / Math.sqrt(sum);
  }
  const group = new Map();
  for (const list of twins) for (const i of list) group.set(i, new Set(list));
  return { vectors, inv, dim, ids, group, unsure: new Set(unsure) };
}

/** How alike the photo (a unit vector) is to every card. */
export function scores({ vectors, inv, dim }, query) {
  const out = new Float32Array(inv.length);
  for (let i = 0, p = 0; i < out.length; i++, p += dim) {
    let sum = 0;
    for (let j = 0; j < dim; j++) sum += vectors[p + j] * query[j];
    out[i] = sum * inv[i];
  }
  return out;
}

/** How alike one row of signed-byte vectors is to a unit vector. */
export function similarity(vectors, row, query) {
  const dim = query.length;
  let dot = 0;
  let sum = 0;
  for (let j = 0, p = row * dim; j < dim; j++, p++) {
    dot += vectors[p] * query[j];
    sum += vectors[p] * vectors[p];
  }
  return dot / Math.sqrt(sum);
}

/** Best card, its lead over the best card that isn't its twin, and the top five. */
export function rank(index, all) {
  const top = [];
  for (let i = 0; i < all.length; i++) {
    if (top.length === 60 && all[i] <= all[top[59]]) continue;
    let at = top.length;
    while (at > 0 && all[top[at - 1]] < all[i]) at--;
    top.splice(at, 0, i);
    if (top.length > 60) top.pop();
  }
  const [best] = top;
  const family = index.group.get(best);
  const rival = top.find((i) => i !== best && !family?.has(i));
  return {
    best,
    score: all[best],
    lead: all[best] - (rival === undefined ? 0 : all[rival]),
    alone: !family && !index.unsure.has(best),
    candidates: top.slice(0, 5).map((i) => ({ cardId: index.ids[i], score: Math.round(all[i] * 1000) / 1000 })),
  };
}

/** Would this be "sure", leaving the wording aside? */
export const isClear = (r, t) => r.alone && r.score >= t.score && r.lead >= t.lead;
