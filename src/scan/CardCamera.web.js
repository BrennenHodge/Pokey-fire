import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { behind, inSight, onScreen } from './frame';
import { recognizer } from './recognizer';
import { createScanLoop } from './scanLoop';
import { allOf, release, shotOf } from './shots';

const WAIT_MS = 120; // between looks for whether there's something to do
const TROUBLE = 4; // pictures in a row that couldn't be read before the scanner is started again

// Browsers hand back 640x480 unless asked, and small print can't be read in that.
async function openStream() {
  const size = { width: { ideal: 1920 }, height: { ideal: 1080 } };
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
  if (track.getCapabilities?.().focusMode?.includes('continuous')) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
  return stream;
}

const PROBLEMS = { NotAllowedError: 'denied', SecurityError: 'denied', NotFoundError: 'missing', OverconstrainedError: 'missing', NotReadableError: 'busy', AbortError: 'busy' };

let settings = { auto: false, foreign: false };
// Outlives the camera, which closes while another page is open, so a card isn't taken again on the way back.
const loop = createScanLoop({ recognizer, settings: () => settings, now: () => performance.now() });

const still = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' };
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The live camera, filling its box. It finds every card in view, however it lies, and takes each one by itself.
 *   active   false to rest, and let go of the camera
 *   area     the part of the box that isn't covered: { x, y, w, h }
 *   auto     false to only take cards with ref.capture(); foreign: they're in a language this device can't read
 *   onShots  gets the cards taken, as live.js and shots.web.js describe them: [{ kind, known, ref, copy, image, thumb, auto }]
 *   onMarks  gets the outline of every card in view, many times a second: [{ id, ref, state, quad (in the box's pixels) }]
 *   onStatus, onLive({ torch: can it be used }), onProblem('denied' | 'missing' | 'busy' | 'unsupported' | 'failed')
 *   onLost   the scanner has stopped working and needs preparing again
 * ref: capture(), torch(on), again(refs) to take those cards once more
 */
export default function CardCamera({ ref, active, area, auto, foreign, onShots, onMarks, onStatus, onLive, onProblem, onLost }) {
  const video = useRef(null);
  const light = useRef(null);
  const pressed = useRef(false);
  const latest = useRef({});
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');
  const [restarts, setRestarts] = useState(0);

  useEffect(() => {
    latest.current = { area, onShots, onMarks, onStatus, onLive, onProblem, onLost };
    settings = { auto, foreign };
  });

  useImperativeHandle(ref, () => ({ capture: () => { pressed.current = true; }, torch: (on) => light.current?.(on), again: loop.again }), []);

  // Let go of the camera while the app is in the background; phones light up a warning otherwise.
  useEffect(() => {
    const change = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, []);

  useEffect(() => {
    if (!visible || !active) return undefined;
    const el = video.current;
    const held = document.createElement('canvas'); // the picture being looked at: the live one moves on meanwhile
    const ctx = held.getContext('2d', { alpha: false });
    let stream = null;
    let stopped = false;
    loop.pause();

    /** A new picture, or a little while. */
    const nextFrame = () =>
      new Promise((resolve) => {
        const timer = setTimeout(resolve, WAIT_MS);
        el.requestVideoFrameCallback?.(() => {
          clearTimeout(timer);
          resolve();
        });
      });

    function hold() {
      const { videoWidth: w, videoHeight: h } = el;
      if (held.width !== w || held.height !== h) Object.assign(held, { width: w, height: h });
      ctx.drawImage(el, 0, 0);
      const [bw, bh] = [el.clientWidth, el.clientHeight];
      return { view: inSight(bw, bh, w, h), clear: behind(latest.current.area, bw, bh, w, h), mark: (m) => ({ ...m, quad: onScreen(m.quad, bw, bh, w, h) }) };
    }

    async function watch() {
      let failures = 0;
      while (!stopped) {
        await nextFrame();
        if (stopped) return;
        if (!el.videoWidth || !el.clientWidth || !latest.current.area) continue;
        const byHand = pressed.current;
        if (!recognizer.ready) {
          // Until this device can recognise cards, the button sends what's in view to the server.
          latest.current.onMarks([]);
          latest.current.onStatus('blind');
          if (byHand) {
            pressed.current = false;
            const { clear } = hold();
            latest.current.onShots([{ kind: 'photo', ...shotOf(held, allOf(clear)) }]);
          }
          await pause(WAIT_MS);
          continue;
        }
        const t0 = performance.now();
        try {
          const { view, clear, mark } = hold();
          if (byHand) {
            pressed.current = false;
            loop.press();
          }
          const { shots, status } = await loop.step(held, view, (marks) => !stopped && latest.current.onMarks(marks.map(mark)));
          if (stopped) return;
          failures = 0;
          latest.current.onStatus(status);
          if (shots.length) latest.current.onShots(shots.map((shot) => ({ ...shot, ...(shot.kind === 'again' ? null : shotOf(held, shot.quad)), auto: !byHand })));
          else if (byHand) latest.current.onShots([{ kind: 'photo', ...shotOf(held, allOf(clear)) }]);
        } catch {
          if (stopped) return;
          if (!recognizer.ready || ++failures >= TROUBLE) {
            failures = 0;
            latest.current.onLost();
          }
          await pause(WAIT_MS * 3);
        }
        await pause(loop.rest(performance.now() - t0));
      }
    }

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { code: 'unsupported' });
        stream = await openStream();
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const track = stream.getVideoTracks()[0];
        // The phone took the camera back (a call, another app): pick it up again.
        track.addEventListener('ended', () => !stopped && setRestarts((n) => n + 1));
        light.current = (on) => track.applyConstraints({ advanced: [{ torch: on }] });
        el.srcObject = stream;
        await el.play();
        latest.current.onLive({ torch: Boolean(track.getCapabilities?.().torch) });
      } catch (e) {
        if (!stopped) latest.current.onProblem(e.code === 'unsupported' ? e.code : PROBLEMS[e.name] || 'failed');
        return;
      }
      await watch();
    })();

    return () => {
      stopped = true;
      light.current = null;
      latest.current.onMarks([]);
      stream?.getTracks().forEach((t) => t.stop());
      el.srcObject = null;
      release(held);
    };
  }, [visible, active, restarts]);

  return <video ref={video} playsInline muted autoPlay aria-label="Camera" style={still} />;
}
