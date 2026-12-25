// Turns what the camera sees, or a photo, into pictures of the cards in it. (shots.web.js is the browser's version and says
// what a shot is.)
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { place, quadCentre, quadHeight, quadWidth, toCamera } from '../../public/scan/pipeline';
import { boxOf, padRect, quadOf, turnOf } from './frame';
import { discard, openPhoto, saveFrame } from './nativePicture';
import { recognizer } from './recognizer';
import { worthTaking } from './worthTaking';

const CARD_W = 800;
const THUMB_W = 120;
const PAD = 0.1;
const MAX_PHOTO = 2400; // a photo may have a whole page of cards in it

async function render(source, steps, width, compress) {
  const ctx = ImageManipulator.manipulate(source);
  steps(ctx);
  ctx.resize({ width });
  const image = await ctx.renderAsync();
  const { base64 } = await image.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
  image.release?.();
  ctx.release?.();
  return `data:image/jpeg;base64,${base64}`;
}

/** How to cut the card at `quad` out of a picture, upright and with a tenth added all round. */
function cutting(quad, { width, height }) {
  const box = padRect(boxOf(quad), PAD, width, height);
  const turn = Math.round(turnOf(quad));
  const angle = (-turn * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  // Turning a picture makes it bigger, so that its corners still fit.
  const whole = { w: Math.floor(Math.abs(box.w * cos) + Math.abs(box.h * sin)), h: Math.floor(Math.abs(box.w * sin) + Math.abs(box.h * cos)) };
  const [x, y] = quadCentre(quad);
  const [dx, dy] = [x - box.x - box.w / 2, y - box.y - box.h / 2];
  const [w, h] = [quadWidth(quad) * (1 + 2 * PAD), quadHeight(quad) * (1 + 2 * PAD)];
  const card = padRect({ x: whole.w / 2 + dx * cos - dy * sin - w / 2, y: whole.h / 2 + dx * sin + dy * cos - h / 2, w, h }, 0, whole.w, whole.h);
  return {
    width: Math.min(CARD_W, card.w),
    steps(ctx) {
      ctx.crop({ originX: box.x, originY: box.y, width: box.w, height: box.h });
      if (turn) ctx.rotate(-turn);
      ctx.crop({ originX: card.x, originY: card.y, width: card.w, height: card.h });
    },
  };
}

/** Shots of the cards at `quads` of a picture being saved. It's thrown away once they're cut. */
function shotsOf(saving, quads) {
  const done = [];
  const shots = quads.map((quad) => {
    const thumb = saving.then((picture) => {
      const { steps } = cutting(quad, picture);
      return render(picture.uri, steps, THUMB_W, 0.7);
    });
    const image = thumb
      .catch(() => {})
      .then(() => saving)
      .then((picture) => {
        const { steps, width } = cutting(quad, picture);
        return render(picture.uri, steps, width, 0.85);
      });
    image.catch(() => {}); // it may never be asked for
    done.push(image);
    return { image, thumb };
  });
  Promise.allSettled(done).then(() => saving.then(discard, () => {}));
  return shots;
}

/** Shots of the cards at `quads` (places in the upright picture) of a camera frame, which can go once this returns. */
export function shotsOfFrame(frame, quads) {
  const there = toCamera(frame);
  return shotsOf(saveFrame(frame), quads.map((quad) => quad.map((p) => place(there, p))));
}

export async function shotsFromPhoto(asset, { lang }) {
  const photo = await openPhoto(asset, MAX_PHOTO);
  const cards = recognizer.ready ? worthTaking(await photo.frame().then(recognizer.readPhoto).catch(() => []), lang) : [];
  const { width: w, height: h } = photo;
  const all = quadOf({ x: w * 0.08, y: h * 0.08, w: w * 0.84, h: h * 0.84 });
  const shots = shotsOf(Promise.resolve(photo), cards.length ? cards.map((card) => card.quad) : [all]);
  await Promise.all(shots.map((shot) => shot.image));
  return shots.map((shot, i) => ({ ...shot, known: cards[i] }));
}
