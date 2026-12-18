// Turns what the camera sees, or a photo, into the picture of one card that gets identified.
//   a shot: { image: JPEG data URL of the card with a tenth added all round, thumb: a tiny one for the tray }
import { looksEmpty, padRect } from './analyze';
import { findCard, findCardInPhoto, quadOf, toGray } from './findCard';

const CARD_W = 800; // plenty to read the small print, and quick to send
const THUMB_W = 120;
const LOOK_W = 180;
const QUALITY = 0.85;
const PAD = 0.1;

const makeCanvas = (w, h) => {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  return canvas;
};

/** Gives a canvas's memory back straight away. Safari is slow to do it alone. */
export function release(canvas) {
  canvas.width = 0;
  canvas.height = 0;
}

/** Draws the card at `quad` (corners, in the source's pixels) upright. Reuses `canvas` if given one. */
export function cropCard(source, quad, canvas = makeCanvas(1, 1)) {
  const [a, b, c, d] = quad;
  const w = (Math.hypot(b[0] - a[0], b[1] - a[1]) + Math.hypot(c[0] - d[0], c[1] - d[1])) / 2;
  const h = (Math.hypot(d[0] - a[0], d[1] - a[1]) + Math.hypot(c[0] - b[0], c[1] - b[1])) / 2;
  const full = w * (1 + 2 * PAD);
  const scale = Math.min(1, CARD_W / full);
  canvas.width = Math.round(full * scale);
  canvas.height = Math.round(h * (1 + 2 * PAD) * scale);
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.scale(scale, scale);
  ctx.rotate(-Math.atan2(b[1] - a[1] + c[1] - d[1], b[0] - a[0] + c[0] - d[0]));
  ctx.translate(-(a[0] + b[0] + c[0] + d[0]) / 4, -(a[1] + b[1] + c[1] + d[1]) / 4);
  ctx.drawImage(source, 0, 0);
  return canvas;
}

const toDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** A shot of what's on the canvas, which can be drawn over as soon as this returns. */
export function shotOf(canvas) {
  const small = makeCanvas(THUMB_W, (THUMB_W * canvas.height) / canvas.width);
  const ctx = small.getContext('2d', { alpha: false });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, small.width, small.height);
  const thumb = small.toDataURL('image/jpeg', 0.7);
  release(small);
  // Encoded in the background, so the viewfinder doesn't stutter.
  const image = new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(toDataUrl(blob)) : reject(new Error('No picture.'))), 'image/jpeg', QUALITY);
  });
  return { image, thumb };
}

function grayOf(source, rect, w) {
  const canvas = makeCanvas(w, (w * rect.h) / rect.w);
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  ctx.drawImage(source, rect.x, rect.y, rect.w, rect.h, 0, 0, canvas.width, canvas.height);
  const { width, height } = canvas;
  const gray = toGray(ctx.getImageData(0, 0, width, height).data, width, height);
  release(canvas);
  return { gray, w: width, h: height, k: rect.w / width };
}

/** Cuts a binder page (3 x 3 pockets filling `page`) into shots, leaving out empty pockets. A shot that might still be one has `pocket`. */
export async function cutPage(source, sw, sh, page) {
  const shots = [];
  const cell = { w: page.w / 3, h: page.h / 3 };
  const canvas = makeCanvas(1, 1);
  for (let i = 0; i < 9; i++) {
    const pocket = { x: page.x + (i % 3) * cell.w, y: page.y + Math.floor(i / 3) * cell.h, ...cell };
    const around = padRect(pocket, 0.08, sw, sh);
    const { gray, w, h, k } = grayOf(source, around, LOOK_W);
    const inside = { x: (pocket.x - around.x) / k, y: (pocket.y - around.y) / k, w: pocket.w / k, h: pocket.h / k };
    if (looksEmpty(gray, w, inside)) continue;
    const guide = { x: inside.x + inside.w * 0.04, y: inside.y + inside.h * 0.04, w: inside.w * 0.92, h: inside.h * 0.92 };
    const found = findCard(gray, w, h, guide);
    const quad = (found?.quad ?? quadOf(guide)).map(([x, y]) => [around.x + x * k, around.y + y * k]);
    const shot = shotOf(cropCard(source, quad, canvas));
    shots.push({ ...shot, image: await shot.image, pocket: !found });
  }
  release(canvas);
  return shots;
}

async function open(asset) {
  try {
    return await createImageBitmap(asset.file ?? (await (await fetch(asset.uri)).blob()));
  } catch {
    const img = new Image();
    img.src = asset.uri;
    await img.decode();
    return img;
  }
}

/** The shots in one of the owner's photos (an image picker asset). Rejects if it isn't a picture this browser can open. */
export async function shotsFromPhoto(asset, { binder }) {
  const picture = await open(asset);
  const w = picture.naturalWidth || picture.width;
  const h = picture.naturalHeight || picture.height;
  const all = { x: 0, y: 0, w, h };
  try {
    if (binder) return await cutPage(picture, w, h, all);
    const small = grayOf(picture, all, w > h ? Math.round((LOOK_W * w) / h) : LOOK_W);
    const found = findCardInPhoto(small.gray, small.w, small.h);
    // Nothing found: the whole photo, with the margin cropCard adds taken off first.
    const inset = { x: (w * PAD) / (1 + 2 * PAD), y: (h * PAD) / (1 + 2 * PAD), w: w / (1 + 2 * PAD), h: h / (1 + 2 * PAD) };
    const canvas = cropCard(picture, found ? found.quad.map(([x, y]) => [x * small.k, y * small.k]) : quadOf(inset));
    const shot = shotOf(canvas);
    shot.image = await shot.image;
    release(canvas);
    return [shot];
  } finally {
    picture.close?.();
    if (asset.uri?.startsWith('blob:')) URL.revokeObjectURL(asset.uri);
  }
}
