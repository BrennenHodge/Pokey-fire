// The scanner's sounds, made on the spot with Web Audio: no files to download, nothing to license.
// Browsers keep audio silent until the page has been touched, so the first touch anywhere wakes it.

let ctx = null;
let out = null;

function audio() {
  if (ctx) return ctx;
  const Ctx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!Ctx) return null;
  try {
    ctx = new Ctx({ latencyHint: 'interactive' });
  } catch {
    return null;
  }
  // A limiter, so sounds that overlap never clip.
  const limit = ctx.createDynamicsCompressor();
  limit.threshold.value = -10;
  limit.ratio.value = 12;
  out = ctx.createGain();
  out.gain.value = 0.55;
  out.connect(limit).connect(ctx.destination);
  return ctx;
}

function wake() {
  const a = audio();
  if (a && a.state !== 'running') a.resume().catch(() => {});
}

if (typeof window !== 'undefined') {
  for (const type of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(type, wake, { capture: true, passive: true });
}

/** The context, if it may play now. */
function ready() {
  const a = audio();
  if (!a) return null;
  if (a.state !== 'running') {
    a.resume().catch(() => {});
    return a.state === 'running' ? a : null;
  }
  return a;
}

let hiss = null;
function noise(a) {
  if (hiss) return hiss;
  hiss = a.createBuffer(1, Math.round(a.sampleRate * 0.3), a.sampleRate);
  const data = hiss.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return hiss;
}

/** A burst of filtered noise: the mechanical part of a sound. */
function burst(a, at, { freq, q = 1, ms, level }) {
  const src = a.createBufferSource();
  src.buffer = noise(a);
  const band = a.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = freq;
  band.Q.value = q;
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(level, at + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, at + ms / 1000);
  src.connect(band).connect(g).connect(out);
  src.start(at);
  src.stop(at + ms / 1000 + 0.02);
}

/** A struck bell: a few out-of-tune partials that ring and fade, the higher ones faster. */
function bell(a, at, { freq, level, seconds }) {
  const partials = [
    [1, 1, 1],
    [2.01, 0.5, 0.7],
    [2.76, 0.32, 0.5],
    [5.4, 0.14, 0.3],
  ];
  for (const [ratio, gain, length] of partials) {
    const osc = a.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq * ratio;
    const g = a.createGain();
    const end = at + seconds * length;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level * gain, at + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(g).connect(out);
    osc.start(at);
    osc.stop(end + 0.02);
  }
}

/** A low thump, felt more than heard. */
function thump(a, at, { from, to, ms, level }) {
  const osc = a.createOscillator();
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + ms / 1000);
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(level, at + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, at + ms / 1000);
  osc.connect(g).connect(out);
  osc.start(at);
  osc.stop(at + ms / 1000 + 0.02);
}

/** A camera shutter: two quick clicks. */
export function shutter() {
  const a = ready();
  if (!a) return;
  const t = a.currentTime + 0.005;
  burst(a, t, { freq: 4200, q: 0.8, ms: 22, level: 0.5 });
  burst(a, t + 0.055, { freq: 2600, q: 0.9, ms: 30, level: 0.35 });
}

/** A cash register: the drawer's "cha", then the bell's "ching". For a card found and priced. */
export function chaChing() {
  const a = ready();
  if (!a) return;
  const t = a.currentTime + 0.005;
  burst(a, t, { freq: 2400, q: 0.7, ms: 70, level: 0.55 });
  thump(a, t, { from: 220, to: 90, ms: 80, level: 0.5 });
  burst(a, t + 0.07, { freq: 5200, q: 1.2, ms: 40, level: 0.3 });
  bell(a, t + 0.13, { freq: 2093, level: 0.34, seconds: 1.1 });
  bell(a, t + 0.16, { freq: 2637, level: 0.26, seconds: 0.95 });
}

/** A soft single note: a card that's already in the tray. */
export function ding() {
  const a = ready();
  if (!a) return;
  bell(a, a.currentTime + 0.005, { freq: 1568, level: 0.2, seconds: 0.45 });
}
