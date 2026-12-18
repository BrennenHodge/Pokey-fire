import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { View } from 'react-native';
import { CameraView } from 'expo-camera';
import { minCardPx, padRect, sharpness, visibleRect } from './analyze';
import { createAutoCapture } from './autoCapture';
import { findCard } from './findCard';
import { cutPage, grayOf, shotOfBox } from './shots';

const FOCUS_W = 320;

// Outlives the camera, which closes while another page is open, so a card isn't taken again on the way back.
const decide = createAutoCapture({ steadyMs: 500, frames: 2, patience: 2500, lastResort: 5000 });

/** The part of a photo inside the guide, in the photo's pixels. */
function guideInPhoto(guide, layout, pic) {
  const view = visibleRect(layout.width, layout.height, pic.width, pic.height);
  const k = view.w / layout.width;
  return { x: view.x + guide.x * k, y: view.y + guide.y * k, w: guide.w * k, h: guide.h * k };
}

/** Where the card is in a photo and how sharp it is. */
async function inspect(source, pic, frame) {
  const area = padRect(frame, 0.24, pic.width, pic.height);
  const { gray, w, h, k } = await grayOf(source, area);
  const guide = { x: (frame.x - area.x) / k, y: (frame.y - area.y) / k, w: frame.w / k, h: frame.h / k };
  const found = findCard(gray, w, h, guide);
  const box = found && { x: area.x + found.box.x * k, y: area.y + found.box.y * k, w: found.box.w * k, h: found.box.h * k };
  let sharp = 0;
  if (box) {
    const patch = await grayOf(source, padRect(box, -0.1, pic.width, pic.height), FOCUS_W);
    sharp = sharpness(patch.gray, patch.w, patch.h);
  }
  return { t: Date.now(), gray, w, h, found, sharp, cardPx: box?.w ?? 0, minPx: minCardPx(frame.w), guide, box };
}

/** The live camera (CardCamera.web.js says what its props are). It looks at a photo about once a second. */
export default function CardCamera({ ref, guide, auto, binder, onShots, onStatus, onLive, onProblem }) {
  const camera = useRef(null);
  const wanted = useRef(false);
  const latest = useRef({});
  const [layout, setLayout] = useState(null);
  const [ready, setReady] = useState(false);
  const [torch, setTorch] = useState(false);

  useEffect(() => {
    latest.current = { guide, auto, onShots, onStatus, onLive, onProblem };
  });

  // The loop below owns the camera; the shutter tells it to keep the next photo.
  useImperativeHandle(ref, () => ({ capture: () => { wanted.current = true; }, torch: async (on) => setTorch(on), again: decide.again }), []);

  useEffect(() => {
    if (!ready || !layout) return undefined;
    let stopped = false;
    let failures = 0;
    decide.resume(Date.now());

    (async () => {
      while (!stopped) {
        const manual = wanted.current;
        if (!latest.current.guide || (!manual && (binder || !latest.current.auto))) {
          await new Promise((r) => setTimeout(r, 120));
          continue;
        }
        let pic = null;
        try {
          // pictureRef keeps the photo in memory, so sampling doesn't fill the phone's storage.
          pic = await camera.current.takePictureAsync({ pictureRef: true, shutterSound: false });
          if (stopped) return;
          const source = pic.uri ?? pic;
          const frame = guideInPhoto(latest.current.guide, layout, pic);
          if (manual) {
            wanted.current = false;
            if (binder) {
              const shots = await cutPage(source, pic.width, pic.height, frame);
              if (!stopped) latest.current.onShots(shots);
            } else {
              const seen = await inspect(source, pic, frame);
              const shot = await shotOfBox(source, seen.box ?? frame, pic.width, pic.height);
              decide.taken(seen);
              if (!stopped) latest.current.onShots([shot]);
            }
          } else {
            const seen = await inspect(source, pic, frame);
            if (stopped) return;
            const next = decide.step(seen);
            latest.current.onStatus(next.status);
            if (next.capture) {
              const shot = await shotOfBox(source, seen.box, pic.width, pic.height);
              if (!stopped) latest.current.onShots([{ ...shot, auto: true }]);
            }
          }
          failures = 0;
        } catch {
          if (stopped) return;
          wanted.current = false;
          if (++failures >= 4) {
            latest.current.onProblem('failed');
            return;
          }
        } finally {
          pic?.release?.();
        }
        await new Promise((r) => setTimeout(r, 150));
      }
    })();

    return () => {
      stopped = true;
    };
  }, [ready, layout, binder]);

  return (
    <View style={{ flex: 1 }} onLayout={(e) => setLayout(e.nativeEvent.layout)}>
      {/* Leave autofocus unset: the camera then focuses continuously. On Android, expo-camera's
          autofocus="on" locks focus on the preview's top-left corner. */}
      <CameraView
        ref={camera}
        style={{ flex: 1 }}
        facing="back"
        animateShutter={false}
        enableTorch={torch}
        onCameraReady={() => {
          setReady(true);
          latest.current.onLive({ torch: true });
        }}
        onMountError={() => latest.current.onProblem('failed')}
      />
    </View>
  );
}
