import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { View } from 'react-native';
import { createAutoCapture, findCard, guideRect, minCardPx, motion, padRect, sharpness, toGray, visibleRect } from './analyze';
import Viewfinder from './Viewfinder';

const TICK_MS = 110;
const SMALL_W = 180; // width of the copy used to find the card
const FOCUS_W = 320; // width of the card patch used to score focus
const isPhone = () => /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);

// expo-camera's web view never asks for a resolution, so browsers hand back 640x480 and cards
// look out of focus. Ask for 1080p, the main back lens and continuous autofocus instead.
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
  const caps = track.getCapabilities?.() || {};
  const apply = (c) => track.applyConstraints({ advanced: [c] }).catch(() => {});
  if (caps.focusMode?.includes('continuous')) await apply({ focusMode: 'continuous' });
  // Phone lenses can't focus closer than 10-15 cm. Zooming in lets the card fill the frame
  // from farther away.
  if (isPhone() && caps.zoom?.max >= 2) await apply({ zoom: Math.max(2, caps.zoom.min) });
  return stream;
}

function cameraError(e) {
  if (e?.name === 'NotAllowedError') return 'Camera access was denied. Allow it in your browser’s site settings, or upload a photo instead.';
  if (e?.name === 'NotFoundError') return 'No camera was found. You can upload a photo instead.';
  if (e?.name === 'NotReadableError') return 'The camera is being used by another app. Close it and try again, or upload a photo.';
  return 'The camera could not be started. You can upload a photo instead.';
}

/** Live camera that takes the picture itself once a card is framed, still and in focus. */
export default function CardCamera({ ref, onCapture, onError }) {
  const video = useRef(null);
  const shoot = useRef(null);
  const handlers = useRef({});
  handlers.current = { onCapture, onError };
  const [layout, setLayout] = useState(null);
  const [status, setStatus] = useState('search');

  useImperativeHandle(ref, () => ({ capture: () => shoot.current?.(null) }), []);

  useEffect(() => {
    let stream;
    let timer;
    let stopped = false;
    let done = false;
    let prev = null;
    const auto = createAutoCapture();
    const small = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const patch = document.createElement('canvas').getContext('2d', { willReadFrequently: true });

    const grayFrom = (ctx, src, w, h) => {
      ctx.canvas.width = w;
      ctx.canvas.height = h;
      ctx.drawImage(video.current, src.x, src.y, src.w, src.h, 0, 0, w, h);
      return toGray(ctx.getImageData(0, 0, w, h).data, w, h);
    };

    // Crop at the camera's own resolution, so the small print keeps every pixel it has.
    shoot.current = (box) => {
      const v = video.current;
      if (done || !v?.videoWidth) return;
      const view = visibleRect(v.clientWidth, v.clientHeight, v.videoWidth, v.videoHeight);
      const g = guideRect(view.w, view.h);
      const r = padRect(box || { ...g, x: g.x + view.x, y: g.y + view.y }, 0.1, v.videoWidth, v.videoHeight);
      const out = document.createElement('canvas');
      out.width = r.w;
      out.height = r.h;
      out.getContext('2d').drawImage(v, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
      done = true;
      setStatus('capture');
      handlers.current.onCapture(out.toDataURL('image/jpeg', 0.92));
    };

    const tick = () => {
      if (stopped || done) return;
      const v = video.current;
      if (v?.videoWidth && v.clientWidth && !document.hidden) {
        const view = visibleRect(v.clientWidth, v.clientHeight, v.videoWidth, v.videoHeight);
        const w = SMALL_W;
        const h = Math.round((w * view.h) / view.w);
        const k = view.w / w;
        const guide = guideRect(w, h);
        const gray = grayFrom(small, view, w, h);
        const found = findCard(gray, w, h, guide);
        let box = null;
        let sharp = 0;
        if (found) {
          const b = found.box;
          box = { x: view.x + b.x * k, y: view.y + b.y * k, w: b.w * k, h: b.h * k };
          const inner = { x: box.x + box.w * 0.1, y: box.y + box.h * 0.1, w: box.w * 0.8, h: box.h * 0.8 };
          const pw = Math.round(Math.min(FOCUS_W, inner.w));
          const ph = Math.round((pw * inner.h) / inner.w);
          sharp = sharpness(grayFrom(patch, inner, pw, ph), pw, ph);
        }
        const next = auto.step({ box: found?.box, move: motion(prev, gray, w, guide), sharp, cardPx: box?.w, minPx: minCardPx(guide.w * k), frameW: w });
        prev = gray;
        setStatus(next.status);
        if (next.ready) return shoot.current(box);
      }
      timer = setTimeout(tick, TICK_MS);
    };

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
        stream = await openStream();
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        video.current.srcObject = stream;
        await video.current.play();
        tick();
      } catch (e) {
        if (!stopped) handlers.current.onError(cameraError(e));
      }
    })();

    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <View style={{ flex: 1 }} onLayout={(e) => setLayout(e.nativeEvent.layout)}>
      <video ref={video} playsInline muted autoPlay style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
      <Viewfinder rect={layout && guideRect(layout.width, layout.height)} status={status} />
    </View>
  );
}
