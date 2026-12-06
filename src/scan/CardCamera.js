import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { View } from 'react-native';
import { CameraView } from 'expo-camera';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { decode } from 'jpeg-js';
import { createAutoCapture, findCard, guideRect, minCardPx, padRect, sharpness, toGray, visibleRect } from './analyze';
import Viewfinder from './Viewfinder';

const SMALL_W = 180;
const FOCUS_W = 320;
// Smaller than on the web: phone lenses can't focus closer than 10-15 cm, and phone photos
// have pixels to spare, so let people hold the card farther back.
const GUIDE = 0.52;

// Crop and shrink a photo, then read its pixels as luma.
async function grayOf(source, r, w, h) {
  const ctx = ImageManipulator.manipulate(source);
  ctx.crop({ originX: r.x, originY: r.y, width: r.w, height: r.h }).resize({ width: w, height: h });
  const image = await ctx.renderAsync();
  const { base64 } = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.92, base64: true });
  image.release?.();
  ctx.release?.();
  const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
  const { data, width, height } = decode(bytes, { useTArray: true });
  return { gray: toGray(data, width, height), w: width, h: height };
}

/** Where the card is in a photo (photo pixels) and how sharp it is. */
async function inspect(source, pic, layout) {
  const view = padRect(visibleRect(layout.width, layout.height, pic.width, pic.height), 0, pic.width, pic.height);
  const small = await grayOf(source, view, SMALL_W, Math.round((SMALL_W * view.h) / view.w));
  const k = view.w / small.w;
  const guide = guideRect(small.w, small.h, GUIDE);
  const result = { found: findCard(small.gray, small.w, small.h, guide)?.box || null, frameW: small.w, minPx: minCardPx(guide.w * k), sharp: 0, box: null };
  if (result.found) {
    const b = result.found;
    result.box = { x: view.x + b.x * k, y: view.y + b.y * k, w: b.w * k, h: b.h * k };
    const inner = padRect(result.box, -0.1, pic.width, pic.height);
    const patch = await grayOf(source, inner, FOCUS_W, Math.round((FOCUS_W * inner.h) / inner.w));
    result.sharp = sharpness(patch.gray, patch.w, patch.h);
  }
  return result;
}

/** Live camera that takes the picture itself once a card is framed, still and in focus. */
export default function CardCamera({ ref, onCapture, onError }) {
  const camera = useRef(null);
  const force = useRef(false);
  const handlers = useRef({});
  handlers.current = { onCapture, onError };
  const [layout, setLayout] = useState(null);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState('search');

  // The loop below owns the camera; a tap on Capture tells it to keep the next photo.
  useImperativeHandle(ref, () => ({ capture: () => { force.current = true; } }), []);

  useEffect(() => {
    if (!ready || !layout) return undefined;
    let stopped = false;
    let failures = 0;
    // Samples are about a second apart here, so far fewer are needed than on live video.
    const auto = createAutoCapture({ stableTicks: 2, patience: 4 });

    (async () => {
      while (!stopped) {
        let pic = null;
        try {
          // pictureRef keeps the photo in memory, so sampling doesn't fill the phone's storage.
          pic = await camera.current.takePictureAsync({ pictureRef: true, shutterSound: false });
          if (stopped) return;
          const source = pic.uri ?? pic;
          let box = null;
          let take = false;
          if (force.current) {
            const view = visibleRect(layout.width, layout.height, pic.width, pic.height);
            const g = guideRect(view.w, view.h, GUIDE);
            box = { ...g, x: g.x + view.x, y: g.y + view.y };
            take = true;
          } else {
            const r = await inspect(source, pic, layout);
            if (stopped) return;
            const next = auto.step({ box: r.found, move: 0, sharp: r.sharp, cardPx: r.box?.w, minPx: r.minPx, frameW: r.frameW });
            setStatus(next.status);
            box = r.box;
            take = next.ready;
          }
          if (take) {
            const c = padRect(box, 0.1, pic.width, pic.height);
            const image = await ImageManipulator.manipulate(source).crop({ originX: c.x, originY: c.y, width: c.w, height: c.h }).renderAsync();
            const { uri } = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.92 });
            if (!stopped) {
              stopped = true;
              handlers.current.onCapture(uri);
            }
            return;
          }
          failures = 0;
        } catch (e) {
          if (stopped) return;
          if (++failures >= 4) {
            handlers.current.onError('Could not take the picture. Try again or upload a photo.');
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
  }, [ready, layout]);

  return (
    <View style={{ flex: 1 }} onLayout={(e) => setLayout(e.nativeEvent.layout)}>
      {/* Leave autofocus unset: the camera then focuses continuously. On Android, expo-camera's
          autofocus="on" locks focus on the preview's top-left corner. */}
      <CameraView
        ref={camera}
        style={{ flex: 1 }}
        facing="back"
        animateShutter={false}
        onCameraReady={() => setReady(true)}
        onMountError={() => handlers.current.onError('The camera could not be started. You can upload a photo instead.')}
      />
      <Viewfinder rect={layout && guideRect(layout.width, layout.height, GUIDE)} status={status} />
    </View>
  );
}
