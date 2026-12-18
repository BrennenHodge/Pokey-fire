// Turns a photo into pictures of the cards in it. (shots.web.js is the browser's version and says what a shot is.)
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { decode } from 'jpeg-js';
import { looksEmpty, padRect } from './analyze';
import { findCard, findCardInPhoto, toGray } from './findCard';

const CARD_W = 800;
const THUMB_W = 120;
const LOOK_W = 180;
const PAD = 0.1;

async function render(source, rect, width, compress) {
  const ctx = ImageManipulator.manipulate(source);
  ctx.crop({ originX: rect.x, originY: rect.y, width: rect.w, height: rect.h });
  if (rect.w > width) ctx.resize({ width });
  const image = await ctx.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
  image.release?.();
  ctx.release?.();
  return saved.base64;
}

/** Part of a photo, shrunk, as grey pixels; k: photo pixels to one of them. */
export async function grayOf(source, rect, width = LOOK_W) {
  const bytes = Uint8Array.from(atob(await render(source, rect, width, 0.92)), (ch) => ch.charCodeAt(0));
  const { data, width: w, height: h } = decode(bytes, { useTArray: true });
  return { gray: toGray(data, w, h), w, h, k: rect.w / w };
}

/** A shot of the card in `box` of a photo of the given size. */
export async function shotOfBox(source, box, width, height) {
  const rect = padRect(box, PAD, width, height);
  const [image, thumb] = [await render(source, rect, CARD_W, 0.85), await render(source, rect, THUMB_W, 0.7)];
  return { image: `data:image/jpeg;base64,${image}`, thumb: `data:image/jpeg;base64,${thumb}` };
}

/** Cuts a binder page (3 x 3 pockets filling `page`) into shots, leaving out empty pockets. */
export async function cutPage(source, width, height, page) {
  const shots = [];
  const cell = { w: page.w / 3, h: page.h / 3 };
  for (let i = 0; i < 9; i++) {
    const pocket = { x: page.x + (i % 3) * cell.w, y: page.y + Math.floor(i / 3) * cell.h, ...cell };
    const around = padRect(pocket, 0.08, width, height);
    const { gray, w, h, k } = await grayOf(source, around);
    const inside = { x: (pocket.x - around.x) / k, y: (pocket.y - around.y) / k, w: pocket.w / k, h: pocket.h / k };
    if (looksEmpty(gray, w, inside)) continue;
    const guide = { x: inside.x + inside.w * 0.04, y: inside.y + inside.h * 0.04, w: inside.w * 0.92, h: inside.h * 0.92 };
    const found = findCard(gray, w, h, guide);
    const b = found?.box ?? guide;
    shots.push({ ...(await shotOfBox(source, { x: around.x + b.x * k, y: around.y + b.y * k, w: b.w * k, h: b.h * k }, width, height)), pocket: !found });
  }
  return shots;
}

export async function shotsFromPhoto({ uri, width, height }, { binder }) {
  const all = { x: 0, y: 0, w: width, h: height };
  if (binder) return cutPage(uri, width, height, all);
  const { gray, w, h, k } = await grayOf(uri, all, width > height ? Math.round((LOOK_W * width) / height) : LOOK_W);
  const b = findCardInPhoto(gray, w, h)?.box;
  return [await shotOfBox(uri, b ? { x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k } : all, width, height)];
}
