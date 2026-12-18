import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { minCardPx, padRect, sharpness, visibleRect } from './analyze';
import { createAutoCapture } from './autoCapture';
import { findCard, quadOf, toGray } from './findCard';
import { cropCard, cutPage, release, shotOf } from './shots';

const LOOK_W = 180; // width of the copy used to find the card
const FOCUS_W = 320; // width of the card patch used to score focus
const QUICKEST = 55; // ms between looks, or four times as long as a look takes on this device
const isPhone = () => /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);

// Browsers hand back 640x480 unless asked, and small print can't be read in that. A binder page has nine cards to
// fit in the picture, so it asks for more.
async function openStream(binder) {
  const size = binder ? { width: { ideal: 3840 }, height: { ideal: 2160 } } : { width: { ideal: 1920 }, height: { ideal: 1080 } };
  const open = (video) => navigator.mediaDevices.getUserMedia({ audio: false, video });
  let stream = await open({ ...size, facingMode: { ideal: 'environment' } });

  // Android Chrome lists every lens ("camera2 2, facing back"). Lens 0 is the main one; the
  // ultra-wide it sometimes picks often can't focus up close.
  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  const main = devices.find((d) => d.kind === 'videoinput' && /camera2? 0, facing back/i.test(d.label));
  if (main && main.deviceId !== stream.getVideoTracks()[0].getSettings().deviceId) {
    stream.getTracks().forEach((t) => t.stop());
    stream = await open({ ...size, deviceId: { exact: main.deviceId } }).catch(() => open({ ...size, facingMode: { ideal: 'environment' } }));
  }

  const track = stream.getVideoTracks()[0];
  const caps = track.getCapabilities?.() || {};
  const apply = (c) => track.applyConstraints({ advanced: [c] }).catch(() => {});
  if (caps.focusMode?.includes('continuous')) await apply({ focusMode: 'continuous' });
  // Phone lenses can't focus closer than 10-15 cm. Zooming in lets the card fill the frame from farther away.
  if (!binder && isPhone() && caps.zoom?.max >= 2) await apply({ zoom: Math.max(2, caps.zoom.min) });
  return stream;
}

const PROBLEMS = { NotAllowedError: 'denied', SecurityError: 'denied', NotFoundError: 'missing', OverconstrainedError: 'missing', NotReadableError: 'busy', AbortError: 'busy' };

// Outlives the camera, which closes while another page is open, so a card isn't taken again on the way back.
const decide = createAutoCapture();

const still = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' };

/**
 * The live camera, filling its box. It takes a picture by itself when a card is held still in the guide.
 *   guide    where the frame is drawn, in the box's pixels; binder: it holds a page of nine
 *   auto     false to only take pictures with ref.capture()
 *   onShots  gets the pictures taken: [{ image, thumb, auto: taken by itself }] (image may be a promise)
 *   onStatus, onLive({ torch: can it be used }), onProblem('denied' | 'missing' | 'busy' | 'unsupported' | 'failed')
 * ref: capture(), torch(on), again() to take the same card once more
 */
export default function CardCamera({ ref, guide, auto, binder, onShots, onStatus, onLive, onProblem }) {
  const video = useRef(null);
  const controls = useRef({});
  const latest = useRef({});
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');
  const [restarts, setRestarts] = useState(0);

  useEffect(() => {
    latest.current = { guide, auto, onShots, onStatus, onLive, onProblem };
  });

  useImperativeHandle(ref, () => ({ capture: () => controls.current.capture?.(), torch: (on) => controls.current.torch?.(on), again: decide.again }), []);

  // Let go of the camera while the app is in the background; phones light up a warning otherwise.
  useEffect(() => {
    const change = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, []);

  useEffect(() => {
    if (!visible) return undefined;
    const el = video.current;
    const look = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const focus = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const held = document.createElement('canvas'); // the best picture so far of the card being held still
    let stream = null;
    let timer = null;
    let request = null;
    let stopped = false;
    let cutting = false;
    let due = 0;
    let last = null;

    const grayFrom = (ctx, src, w, h) => {
      ctx.canvas.width = w;
      ctx.canvas.height = h;
      ctx.drawImage(el, src.x, src.y, src.w, src.h, 0, 0, w, h);
      return toGray(ctx.getImageData(0, 0, w, h).data, w, h);
    };

    /** The guide, in the video's pixels. */
    function guideInVideo() {
      const view = visibleRect(el.clientWidth, el.clientHeight, el.videoWidth, el.videoHeight);
      const k = view.w / el.clientWidth;
      const g = latest.current.guide;
      return { x: view.x + g.x * k, y: view.y + g.y * k, w: g.w * k, h: g.h * k };
    }

    const usable = () => el.videoWidth && el.clientWidth && latest.current.guide;

    function examine(t) {
      const frame = guideInVideo();
      const area = padRect(frame, 0.24, el.videoWidth, el.videoHeight);
      const w = LOOK_W;
      const h = Math.round((w * area.h) / area.w);
      const k = area.w / w;
      const gray = grayFrom(look, area, w, h);
      const inLook = { x: (frame.x - area.x) / k, y: (frame.y - area.y) / k, w: frame.w / k, h: frame.h / k };
      const found = findCard(gray, w, h, inLook);
      const quad = found && found.quad.map(([x, y]) => [area.x + x * k, area.y + y * k]);
      let sharp = 0;
      if (found) {
        const b = found.box;
        const inner = { x: area.x + (b.x + b.w * 0.1) * k, y: area.y + (b.y + b.h * 0.1) * k, w: b.w * 0.8 * k, h: b.h * 0.8 * k };
        const pw = Math.round(Math.min(FOCUS_W, inner.w));
        const ph = Math.round((pw * inner.h) / inner.w);
        sharp = sharpness(grayFrom(focus, inner, pw, ph), pw, ph);
      }
      last = { t, gray, w, h, found, sharp, cardPx: found ? found.box.w * k : 0, minPx: minCardPx(frame.w), guide: inLook, quad };
      return last;
    }

    function tick(t) {
      const frame = examine(t);
      if (!latest.current.auto) return;
      const next = decide.step(frame);
      if (next.keep) cropCard(el, frame.quad, held);
      latest.current.onStatus(next.status);
      if (next.capture) latest.current.onShots([{ ...shotOf(held), auto: true }]);
    }

    async function capturePage() {
      if (cutting) return;
      cutting = true;
      // A copy to cut up: the live picture moves on meanwhile.
      const copy = document.createElement('canvas');
      const page = padRect(guideInVideo(), 0, el.videoWidth, el.videoHeight);
      copy.width = page.w;
      copy.height = page.h;
      copy.getContext('2d', { alpha: false }).drawImage(el, page.x, page.y, page.w, page.h, 0, 0, page.w, page.h);
      try {
        const shots = await cutPage(copy, page.w, page.h, { x: 0, y: 0, w: page.w, h: page.h });
        if (!stopped) latest.current.onShots(shots);
      } finally {
        release(copy);
        cutting = false;
      }
    }

    controls.current = {
      capture() {
        if (!usable()) return;
        if (binder) {
          capturePage();
          return;
        }
        const frame = examine(performance.now());
        cropCard(el, frame.quad ?? quadOf(guideInVideo()), held);
        decide.taken(frame);
        latest.current.onStatus('got');
        latest.current.onShots([shotOf(held)]);
      },
      torch: (on) => stream?.getVideoTracks()[0]?.applyConstraints({ advanced: [{ torch: on }] }),
    };

    // Look at new frames as they arrive, but never so often that the phone stutters.
    const perFrame = typeof el.requestVideoFrameCallback === 'function';
    function next() {
      if (stopped) return;
      if (perFrame) request = el.requestVideoFrameCallback(frameReady);
      else timer = setTimeout(frameReady, QUICKEST);
    }
    function frameReady() {
      const t = performance.now();
      if (t >= due && usable() && !binder && latest.current.auto) {
        tick(t);
        due = t + Math.max(QUICKEST, (performance.now() - t) * 4);
      }
      next();
    }

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { code: 'unsupported' });
        stream = await openStream(binder);
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const track = stream.getVideoTracks()[0];
        // The phone took the camera back (a call, another app): pick it up again.
        track.addEventListener('ended', () => !stopped && setRestarts((n) => n + 1));
        el.srcObject = stream;
        await el.play();
        decide.resume(performance.now());
        latest.current.onLive({ torch: Boolean(track.getCapabilities?.().torch) });
        next();
      } catch (e) {
        if (!stopped) latest.current.onProblem(e.code === 'unsupported' ? e.code : PROBLEMS[e.name] || 'failed');
      }
    })();

    return () => {
      stopped = true;
      clearTimeout(timer);
      if (perFrame && request != null) el.cancelVideoFrameCallback(request);
      stream?.getTracks().forEach((t) => t.stop());
      el.srcObject = null;
      [look.canvas, focus.canvas, held].forEach(release);
      controls.current = {};
    };
  }, [visible, binder, restarts]);

  return <video ref={video} playsInline muted autoPlay aria-label="Camera" style={still} />;
}
