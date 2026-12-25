// Turns what the camera sees, or a photo, into pictures of the cards in it.
//   a shot: { image: JPEG data URL of one card with a tenth added all round (or a promise of it), thumb: a tiny one for the
//             tray, known: what this device has made of it }
import { quadOf } from './frame';
import { recognizer } from './recognizer';
import { worthTaking } from './worthTaking';

const CARD_W = 800; // plenty to read the small print, and quick to send
const THUMB_W = 120;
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

/** Draws the card at `quad` (corners, in the source's pixels) upright. */
function cropCard(source, quad) {
  const [a, b, c, d] = quad;
  const w = (Math.hypot(b[0] - a[0], b[1] - a[1]) + Math.hypot(c[0] - d[0], c[1] - d[1])) / 2;
  const h = (Math.hypot(d[0] - a[0], d[1] - a[1]) + Math.hypot(c[0] - b[0], c[1] - b[1])) / 2;
  const full = w * (1 + 2 * PAD);
  const scale = Math.min(1, CARD_W / full);
  const canvas = makeCanvas(full * scale, h * (1 + 2 * PAD) * scale);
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

/** A shot of the card at `quad`. The source can be drawn over as soon as this returns. */
export function shotOf(source, quad) {
  const canvas = cropCard(source, quad);
  const small = makeCanvas(THUMB_W, (THUMB_W * canvas.height) / canvas.width);
  const ctx = small.getContext('2d', { alpha: false });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, small.width, small.height);
  const thumb = small.toDataURL('image/jpeg', 0.7);
  release(small);
  // Encoded in the background, so the viewfinder doesn't stutter.
  const image = new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      release(canvas);
      if (blob) resolve(toDataUrl(blob));
      else reject(new Error('No picture.'));
    }, 'image/jpeg', QUALITY);
  });
  image.catch(() => {}); // it may never be asked for
  return { image, thumb };
}

/** Corners that make cropCard, which adds a margin, show exactly this. */
export const allOf = ({ x, y, w, h }) => quadOf({ x: x + (w * PAD) / (1 + 2 * PAD), y: y + (h * PAD) / (1 + 2 * PAD), w: w / (1 + 2 * PAD), h: h / (1 + 2 * PAD) });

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

/** The cards in one of the owner's photos (an image picker asset), as shots. Rejects if it isn't a picture this browser can open. */
export async function shotsFromPhoto(asset, { lang }) {
  const picture = await open(asset);
  const w = picture.naturalWidth || picture.width;
  const h = picture.naturalHeight || picture.height;
  try {
    const cards = recognizer.ready ? worthTaking(await recognizer.readPhoto(picture).catch(() => []), lang) : [];
    // Nothing found, or nothing to find it with: the server gets the whole photo.
    const shots = cards.length ? cards.map(({ quad, ...known }) => ({ ...shotOf(picture, quad), known })) : [shotOf(picture, allOf({ x: 0, y: 0, w, h }))];
    await Promise.all(shots.map((shot) => shot.image));
    return shots;
  } finally {
    picture.close?.();
    if (asset.uri?.startsWith('blob:')) URL.revokeObjectURL(asset.uri);
  }
}
