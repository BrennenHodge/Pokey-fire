// Draws the share picture in the browser: the total and a fan of the best cards. 'tall' (1080×1350) is
// for posting; 'wide' (1200×630) is the preview shown when the link is pasted into a message.
import { hiRes, sizeLabel } from '../portfolio';
import { money, ORANGE } from '../theme';
import { priceLabel } from './worth';

export const posterSupported = typeof document !== 'undefined';

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const INK = '#f3f4f6';
const DIM = 'rgba(243,244,246,0.72)';
const RATIO = 88 / 63;

// TCGplayer doesn't let its pictures be drawn on a canvas, so don't ask.
const drawable = (src) => typeof src === 'string' && !src.includes('tcgplayer');

function loadImage(src) {
  return new Promise((resolve) => {
    if (!drawable(src)) return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

// The picture site sometimes fails for a moment, so there is one more try.
async function pictureOf({ image }) {
  const load = async () => (await loadImage(hiRes(image))) || loadImage(image);
  const picture = await load();
  if (picture || !drawable(image) || !navigator.onLine) return picture;
  await new Promise((resolve) => setTimeout(resolve, 2000));
  return load();
}

function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else {
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
}

const font = (weight, size) => `${weight} ${Math.round(size)}px ${FONT}`;

/** The text cut to fit `width`. */
function clip(ctx, text, width) {
  if (ctx.measureText(text).width <= width) return text;
  let cut = text;
  while (cut && ctx.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/** The text on up to `max` lines that fit `width`. */
function wrap(ctx, text, width, max) {
  const lines = [];
  for (const word of text.split(/\s+/)) {
    const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
    const full = lines.length === max;
    if (lines.length && (full || ctx.measureText(longer).width <= width)) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines.map((line) => clip(ctx, line, width));
}

// A card without a picture we can draw: its name and price on a plain card. (0, 0) is its middle.
// Only the left (side -1) or right (1) edge of it shows when it's behind another card.
function drawPlainCard(ctx, item, w, h, side) {
  const x = (side > 0 ? 1 : -1) * w * 0.4;
  const room = side ? w * 0.26 : w * 0.8;
  const size = side ? w * 0.066 : w * 0.115;
  const fill = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
  fill.addColorStop(0, '#3d434e');
  fill.addColorStop(1, '#22262d');
  ctx.fillStyle = fill;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = Math.max(1, w * 0.008);
  roundedRect(ctx, -w / 2 + w * 0.045, -h / 2 + w * 0.045, w * 0.91, h - w * 0.09, w * 0.03);
  ctx.stroke();
  ctx.textAlign = side > 0 ? 'right' : 'left';
  ctx.fillStyle = INK;
  ctx.font = font(700, size);
  wrap(ctx, item.name, room, 6).forEach((line, i) => ctx.fillText(line, x, -h / 2 + w * 0.1 + size * (1 + i * 1.22)));
  ctx.fillText(priceLabel(item), x, h / 2 - w * 0.11, room);
}

// One card, centred on (cx, cy), turned by `angle` degrees. `side`: see drawPlainCard.
function drawCard(ctx, { img, item }, { cx, cy, w, angle, side }) {
  const h = w * RATIO;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((angle * Math.PI) / 180);
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = w * 0.14;
  ctx.shadowOffsetY = w * 0.05;
  ctx.fillStyle = '#22262d';
  roundedRect(ctx, -w / 2, -h / 2, w, h, w * 0.045);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.clip();
  if (img) ctx.drawImage(img, -w / 2, -h / 2, w, h);
  else drawPlainCard(ctx, item, w, h, side);
  ctx.restore();
}

function drawFan(ctx, cards, { cx, cy, cw, spread }) {
  const n = cards.length;
  const offsets = cards.map((_, i) => i - (n - 1) / 2).sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
  // Outer cards first so the best card ends up on top.
  for (let rank = n - 1; rank >= 0; rank--) {
    const o = offsets[rank];
    drawCard(ctx, cards[rank], { cx: cx + o * spread, cy: cy + o * o * cw * 0.05, w: cw * (1 - Math.abs(o) * 0.08), angle: o * 7, side: rank ? Math.sign(o) : 0 });
  }
}

// The best card's own colours, blurred across the background: the picture shrunk to a few dots and stretched.
function drawBackground(ctx, img, W, H) {
  ctx.fillStyle = '#0c0d10';
  ctx.fillRect(0, 0, W, H);
  if (img) {
    const dots = document.createElement('canvas');
    dots.width = 6;
    dots.height = 6;
    const small = dots.getContext('2d');
    small.imageSmoothingQuality = 'high';
    small.drawImage(img, 0, 0, 6, 6);
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    // Stretched past the edges, where the blur would otherwise show the dots' corners.
    ctx.drawImage(dots, -W * 0.2, -H * 0.2, W * 1.4, H * 1.4);
    ctx.restore();
  }
  const shade = ctx.createLinearGradient(0, 0, 0, H);
  shade.addColorStop(0, 'rgba(12,13,16,0.82)');
  shade.addColorStop(0.5, 'rgba(12,13,16,0.5)');
  shade.addColorStop(1, 'rgba(12,13,16,0.86)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, H);
}

function drawFlame(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 206, size / 206);
  ctx.translate(-198, -150);
  ctx.fillStyle = ORANGE;
  ctx.fill(new Path2D('M256 150c18 36 58 62 58 122c0 46-27 82-58 82s-58-36-58-82c0-34 16-54 30-72c2 22 10 36 22 42c-6-34-6-62 6-92z'));
  ctx.fillStyle = '#ffd9a0';
  ctx.fill(new Path2D('M256 262c10 18 26 30 26 54c0 20-12 34-26 34s-26-14-26-34c0-16 8-26 14-34c2 10 6 16 12 18c-3-14-3-26 0-38z'));
  ctx.restore();
}

function fitted(ctx, text, weight, maxSize, room) {
  let size = maxSize;
  for (ctx.font = font(weight, size); ctx.measureText(text).width > room && size > 24; size -= 2) ctx.font = font(weight, size - 2);
}

/** Returns a canvas. `stats` comes from portfolioStats(). */
async function renderPoster({ name, stats, format = 'tall', host = '' }) {
  const tall = format === 'tall';
  const [W, H] = tall ? [1080, 1350] : [1200, 630];
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const hand = await Promise.all(stats.finest.map(async (item) => ({ item, img: await pictureOf(item) })));
  const pictured = hand.filter((card) => card.img);

  drawBackground(ctx, pictured[0]?.img, W, H);

  const x = tall ? 72 : 64;
  const room = tall ? W - 144 : 480;
  const y = tall ? { title: 124, total: 262, meta: 326, foot: H - 64 } : { title: 226, total: 330, meta: 384, foot: H - 58 };
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  ctx.fillStyle = DIM;
  ctx.font = font(600, tall ? 40 : 30);
  ctx.fillText(clip(ctx, name ? `${name}’s Pokémon cards` : 'My Pokémon cards', room), x, y.title);
  ctx.fillStyle = INK;
  const total = money(stats.total);
  fitted(ctx, total, 700, tall ? 140 : 100, room);
  ctx.fillText(total, x - 4, y.total);
  ctx.fillStyle = DIM;
  ctx.font = font(500, tall ? 36 : 28);
  ctx.fillText(sizeLabel(stats), x, y.meta, room);

  // Cards without a picture are left out when there are enough with one.
  drawFan(ctx, pictured.length >= 3 ? pictured : hand, tall ? { cx: W / 2, cy: 800, cw: 400, spread: 158 } : { cx: 872, cy: 312, cw: 232, spread: 92 });

  const flame = tall ? 52 : 40;
  drawFlame(ctx, x, y.foot - flame * 0.8, flame);
  ctx.fillStyle = INK;
  ctx.font = font(700, tall ? 36 : 28);
  ctx.fillText('Poke Fire', x + flame * 0.72, y.foot);
  if (tall) {
    ctx.fillStyle = DIM;
    ctx.font = font(500, 32);
    ctx.textAlign = 'right';
    ctx.fillText(host, W - 72, y.foot);
  }
  return canvas;
}

export async function posterBlob(options) {
  const canvas = await renderPoster(options);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
}

export async function posterDataUrl(options) {
  const canvas = await renderPoster(options);
  return canvas.toDataURL('image/jpeg', 0.82);
}
