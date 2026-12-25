// Rectangles and corners: where things on the screen are in the camera's picture, and the other way round.

/** Part of a source picture (sw x sh) that a viewfinder (bw x bh) shows with object-fit: cover. */
export function visibleRect(bw, bh, sw, sh) {
  const scale = Math.max(bw / sw, bh / sh);
  const w = bw / scale;
  const h = bh / scale;
  return { x: (sw - w) / 2, y: (sh - h) / 2, w, h };
}

/** The part of the picture behind `area` ({ x, y, w, h } on the screen) of a viewfinder w x h that shows a picture sw x sh. */
export function behind(area, w, h, sw, sh) {
  const view = visibleRect(w, h, sw, sh);
  const k = view.w / w;
  return { x: view.x + area.x * k, y: view.y + area.y * k, w: area.w * k, h: area.h * k };
}

/**
 * Where to look for cards: all of the picture that's showing, also under the bars, which can be seen through, and a little
 * past the edge of the screen, so a card that's nearly in view counts.
 */
export const inSight = (w, h, sw, sh) => padRect(visibleRect(w, h, sw, sh), 0.06, sw, sh);

/** Corners in the picture as corners on the screen. */
export function onScreen(quad, w, h, sw, sh) {
  const view = visibleRect(w, h, sw, sh);
  const k = w / view.w;
  return quad.map(([x, y]) => [(x - view.x) * k, (y - view.y) * k]);
}

/** Grow a rectangle by a share of its size and clamp it to a picture; whole pixels. */
export function padRect(r, pad, maxW, maxH) {
  const x = Math.max(0, Math.round(r.x - r.w * pad));
  const y = Math.max(0, Math.round(r.y - r.h * pad));
  return { x, y, w: Math.min(maxW, Math.round(r.x + r.w * (1 + pad))) - x, h: Math.min(maxH, Math.round(r.y + r.h * (1 + pad))) - y };
}

/** The upright rectangle round some corners. */
export function boxOf(quad) {
  const xs = quad.map((p) => p[0]);
  const ys = quad.map((p) => p[1]);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export const quadOf = ({ x, y, w, h }) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

/** How far a card is turned from upright, in degrees clockwise. */
export const turnOf = ([a, b, c, d]) => (Math.atan2(b[1] - a[1] + c[1] - d[1], b[0] - a[0] + c[0] - d[0]) * 180) / Math.PI;
