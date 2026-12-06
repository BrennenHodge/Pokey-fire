// Draws the share picture in the browser: the total, a fan of the top cards and a strip of
// the next ones. 'tall' (1080×1350) is for posting or saving; 'wide' (1200×630) is the
// preview picture shown when the link is pasted into a message.
import { itemValue } from '../collection';
import { hiRes, plural } from '../portfolio';
import { money } from '../theme';

export const posterSupported = typeof document !== 'undefined';

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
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

// One card, centred on (cx, cy), turned by `angle` degrees.
function drawCard(ctx, img, item, cx, cy, w, angle = 0) {
  const h = w * (88 / 63);
  const r = w * 0.045;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((angle * Math.PI) / 180);
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = w * 0.12;
  ctx.shadowOffsetY = w * 0.05;
  ctx.fillStyle = '#1d1d21';
  roundedRect(ctx, -w / 2, -h / 2, w, h, r);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  roundedRect(ctx, -w / 2, -h / 2, w, h, r);
  ctx.clip();
  if (img) ctx.drawImage(img, -w / 2, -h / 2, w, h);
  else {
    ctx.fillStyle = '#2a1c15';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = '#f5f5f5';
    ctx.font = `800 ${Math.max(12, Math.round(w * 0.1))}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(item.name.slice(0, 16), 0, 0, w * 0.86);
  }
  ctx.restore();
}

function drawFan(ctx, top, images, cx, cy, cw, spread) {
  const n = top.length;
  const offsets = top.map((_, i) => i - (n - 1) / 2).sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
  // Outer cards first so the best card ends up on top.
  for (let rank = n - 1; rank >= 0; rank--) {
    const o = offsets[rank];
    const scale = 1 - Math.abs(o) * 0.08;
    drawCard(ctx, images[rank], top[rank], cx + o * spread, cy + o * o * cw * 0.05, cw * scale, o * 7);
  }
}

function fitText(ctx, text, weight, maxSize, maxWidth) {
  let size = maxSize;
  do {
    ctx.font = `${weight} ${size}px ${FONT}`;
    size -= 2;
  } while (ctx.measureText(text).width > maxWidth && size > 20);
}

function spaced(ctx, px) {
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${px}px`;
}

/** Returns a canvas. `stats` comes from portfolioStats(). */
export async function renderPoster({ name, stats, format = 'tall', host = '' }) {
  const tall = format === 'tall';
  const W = tall ? 1080 : 1200;
  const H = tall ? 1350 : 630;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  const top = stats.top;
  const strip = tall ? stats.ranked.slice(5, 12) : [];
  const [topImages, stripImages] = await Promise.all([
    Promise.all(top.map(async (i) => (await loadImage(hiRes(i.image))) || loadImage(i.image))),
    Promise.all(strip.map((i) => loadImage(i.image))),
  ]);

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#40200d');
  bg.addColorStop(0.45, '#1a110d');
  bg.addColorStop(1, '#0a0a0c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const fan = tall ? { cx: W / 2, cy: strip.length ? 742 : 830, cw: 330, spread: 160 } : { cx: 880, cy: 320, cw: 215, spread: 96 };
  const glow = ctx.createRadialGradient(fan.cx, fan.cy, 0, fan.cx, fan.cy, fan.cw * 2.2);
  glow.addColorStop(0, 'rgba(255,90,31,0.34)');
  glow.addColorStop(1, 'rgba(255,90,31,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  const x = tall ? 72 : 64;
  const textRoom = tall ? W - 144 : 470;
  const y = tall ? { brand: 104, eyebrow: 196, total: 336, meta: 404, best: 0 } : { brand: 90, eyebrow: 214, total: 318, meta: 372, best: 424 };
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  spaced(ctx, 3);
  ctx.fillStyle = '#ff5a1f';
  ctx.font = `900 ${tall ? 30 : 24}px ${FONT}`;
  ctx.fillText('POKEY FIRE', x, y.brand);

  ctx.fillStyle = 'rgba(255,255,255,0.74)';
  ctx.font = `800 ${tall ? 30 : 22}px ${FONT}`;
  ctx.fillText(`${name.toUpperCase().slice(0, 24)}’S PORTFOLIO`, x, y.eyebrow, textRoom);

  spaced(ctx, 0);
  ctx.fillStyle = '#ffffff';
  fitText(ctx, money(stats.total), 900, tall ? 150 : 104, textRoom);
  ctx.fillText(money(stats.total), x, y.total);

  ctx.fillStyle = 'rgba(255,255,255,0.78)';
  ctx.font = `600 ${tall ? 34 : 25}px ${FONT}`;
  ctx.fillText(`${plural(stats.cards, 'card')} · ${plural(stats.setCount, 'set')}`, x, y.meta, textRoom);
  const best = stats.best ? `Top card: ${stats.best.name}, ${money(itemValue(stats.best))}` : '';
  if (!tall && best) ctx.fillText(best, x, y.best, textRoom);

  drawFan(ctx, top, topImages, fan.cx, fan.cy, fan.cw, fan.spread);

  if (strip.length) {
    const gap = 16;
    const w = (W - 144 - gap * 6) / 7;
    const start = (W - (strip.length * w + (strip.length - 1) * gap)) / 2;
    strip.forEach((item, i) => drawCard(ctx, stripImages[i], item, start + i * (w + gap) + w / 2, 1128, w));
  }

  ctx.font = `600 ${tall ? 28 : 22}px ${FONT}`;
  ctx.fillStyle = 'rgba(255,255,255,0.74)';
  if (tall) {
    if (best) ctx.fillText(best, x, H - 56, W - 144 - 300);
    ctx.textAlign = 'right';
    ctx.fillText(host, W - 72, H - 56);
  } else {
    ctx.fillText(host, x, H - 56, textRoom);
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
