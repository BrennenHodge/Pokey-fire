// What the camera needs to know about a picture: where to look, how sharp it is, whether it has changed.
// Pure functions over grey pixels, so the same code runs on the web camera and on native photos.
import { CARD_ASPECT } from './findCard';

/**
 * Where the guide frame goes in a viewfinder, w x h.
 * share: its width relative to the viewfinder; top/bottom: space to leave clear above and below it.
 */
export function guideRect(w, h, { share = 0.72, top = 0, bottom = 0 } = {}) {
  const room = Math.max(40, h - top - bottom);
  const gw = Math.min(w * share, room * CARD_ASPECT);
  const gh = gw / CARD_ASPECT;
  return { x: (w - gw) / 2, y: top + (room - gh) / 2, w: gw, h: gh };
}

/** Part of a source picture (sw x sh) that a viewfinder (bw x bh) shows with object-fit: cover. */
export function visibleRect(bw, bh, sw, sh) {
  const scale = Math.max(bw / sw, bh / sh);
  const w = bw / scale;
  const h = bh / scale;
  return { x: (sw - w) / 2, y: (sh - h) / 2, w, h };
}

/** Grow a rectangle by a share of its size and clamp it to a picture; whole pixels. */
export function padRect(r, pad, maxW, maxH) {
  const x = Math.max(0, Math.round(r.x - r.w * pad));
  const y = Math.max(0, Math.round(r.y - r.h * pad));
  return { x, y, w: Math.min(maxW, Math.round(r.x + r.w * (1 + pad))) - x, h: Math.min(maxH, Math.round(r.y + r.h * (1 + pad))) - y };
}

const EDGE_MIN = 8; // luma change per pixel that counts as an edge rather than noise

/**
 * Focus score for a grey patch: Laplacian energy relative to gradient energy, so contrast and
 * brightness cancel out. Camera noise looks like detail to a Laplacian, so the patch is smoothed
 * first and only pixels on real edges count. Roughly 1+ is sharp, under 0.5 is visibly blurred.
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

/** Mean brightness, 0..255. */
export function brightness(gray) {
  let sum = 0;
  for (let i = 0; i < gray.length; i += 7) sum += gray[i];
  return (sum * 7) / gray.length;
}

const LOOK_W = 14;
const LOOK_H = 20;

/** A tiny, brightness-free copy of what's inside four corners, to tell whether it's still the same card. */
export function lookAt(gray, w, h, [a, b, c, d]) {
  const out = new Float32Array(LOOK_W * LOOK_H);
  let sum = 0;
  for (let j = 0; j < LOOK_H; j++) {
    const v = 0.06 + (0.88 * (j + 0.5)) / LOOK_H;
    for (let i = 0; i < LOOK_W; i++) {
      const u = 0.06 + (0.88 * (i + 0.5)) / LOOK_W;
      const at = (k) => (a[k] * (1 - u) + b[k] * u) * (1 - v) + (d[k] * (1 - u) + c[k] * u) * v;
      const x = Math.min(w - 2, Math.max(1, Math.round(at(0))));
      const y = Math.min(h - 2, Math.max(1, Math.round(at(1))));
      let s = 0;
      for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) s += gray[yy * w + xx];
      out[j * LOOK_W + i] = s;
      sum += s;
    }
  }
  const mean = sum / out.length;
  let power = 0;
  for (let k = 0; k < out.length; k++) {
    out[k] -= mean;
    power += out[k] * out[k];
  }
  const scale = power ? 1 / Math.sqrt(power) : 0;
  for (let k = 0; k < out.length; k++) out[k] *= scale;
  return out;
}

/** How alike two looks are: 1 the same, around 0 nothing in common. */
export function likeness(a, b) {
  let sum = 0;
  for (let k = 0; k < a.length; k++) sum += a[k] * b[k];
  return sum;
}

const MIN_CARD_PX = 300; // card width in camera pixels; below this the small print is unreadable

/** Smallest card width worth capturing, relaxed for low-resolution cameras. */
export const minCardPx = (guidePx) => Math.min(MIN_CARD_PX, guidePx * 0.75);

/** True for an empty binder pocket: a flat patch, whatever its colour. pocket: { x, y, w, h } in the grey picture. */
export function looksEmpty(gray, w, pocket) {
  const x0 = Math.round(pocket.x + pocket.w * 0.2);
  const x1 = Math.round(pocket.x + pocket.w * 0.8);
  const y0 = Math.round(pocket.y + pocket.h * 0.2);
  const y1 = Math.round(pocket.y + pocket.h * 0.8);
  let edges = 0;
  let n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      if (Math.abs(gray[i + 1] - gray[i]) + Math.abs(gray[i + w] - gray[i]) > 14) edges++;
      n++;
    }
  }
  return !n || edges / n < 0.05;
}
