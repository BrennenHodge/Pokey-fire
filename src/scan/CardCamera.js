import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';
import { Camera, CommonResolutions, useCameraDevice, useFrameOutput } from 'react-native-vision-camera';
import { createSynchronizable, scheduleOnRN } from 'react-native-worklets';
import { uprightSize } from '../../public/scan/pipeline';
import { behind, inSight, onScreen, quadOf } from './frame';
import { recognizer } from './recognizer';
import { createScanLoop } from './scanLoop';
import { shotsOfFrame } from './shots';

const TROUBLE = 4; // pictures in a row that couldn't be read before the scanner is started again
const TURNS = { up: 0, left: 90, down: 180, right: 270 }; // how far a picture has to be turned clockwise to be upright
const android = Platform.OS === 'android';
const ORDER = android ? [0, 1, 2] : [2, 1, 0]; // where red, green and blue are in a pixel
const nothing = () => {};
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let settings = { auto: false, foreign: false };
// Outlives the camera, which closes while another page is open, so a card isn't taken again on the way back.
const loop = createScanLoop({ recognizer, settings: () => settings });

/** The camera's picture for public/scan/engine.js. It's the camera's own memory, so it's gone once the frame is let go of. */
function pictureOf(frame) {
  const source = android ? frame.getPlanes()[0] : frame;
  return { data: new Uint8Array(source.getPixelBuffer()), width: frame.width, height: frame.height, stride: source.bytesPerRow, turn: TURNS[frame.orientation] ?? 0, order: ORDER };
}

/** The live camera (CardCamera.web.js says what its props are). */
export default function CardCamera({ ref, active, area, auto, foreign, onShots, onMarks, onStatus, onLive, onProblem, onLost }) {
  const device = useCameraDevice('back');
  const pressed = useRef(false);
  const failures = useRef(0);
  const mounted = useRef(true);
  const latest = useRef({});
  const [layout, setLayout] = useState(null);
  const [front, setFront] = useState(() => AppState.currentState !== 'background');
  const [started, setStarted] = useState(false);
  const [torch, setTorch] = useState(false);
  const [busy] = useState(() => createSynchronizable(false));

  useEffect(() => {
    latest.current = { area, layout, onShots, onMarks, onStatus, onLive, onProblem, onLost };
    settings = { auto, foreign };
  });

  useImperativeHandle(ref, () => ({ capture: () => { pressed.current = true; }, torch: async (on) => setTorch(on), again: loop.again }), []);

  useEffect(() => {
    mounted.current = true;
    loop.pause();
    const listener = AppState.addEventListener('change', (state) => {
      setFront(state !== 'background');
      loop.pause();
    });
    return () => {
      mounted.current = false;
      listener.remove();
      latest.current.onMarks([]);
    };
  }, []);

  useEffect(() => {
    if (active) return;
    loop.pause();
    setTorch(false);
    latest.current.onMarks([]);
  }, [active]);

  useEffect(() => {
    if (device) return undefined;
    const timer = setTimeout(() => latest.current.onProblem('missing'), 1500);
    return () => clearTimeout(timer);
  }, [device]);

  /** One picture, start to finish. */
  const look = useCallback(async (frame) => {
    const now = latest.current;
    if (!mounted.current || !now.layout || !now.area) return;
    const byHand = pressed.current;
    pressed.current = false;
    const picture = pictureOf(frame);
    const { w, h } = uprightSize(picture);
    const { width: bw, height: bh } = now.layout;
    const clear = behind(now.area, bw, bh, w, h);
    const whole = () => shotsOfFrame(picture, [quadOf({ x: clear.x + clear.w * 0.08, y: clear.y + clear.h * 0.08, w: clear.w * 0.84, h: clear.h * 0.84 })]).map((shot) => ({ kind: 'photo', ...shot }));
    if (!recognizer.ready) {
      // Until this phone can recognise cards, the button sends what's in view to the server.
      now.onMarks([]);
      now.onStatus('blind');
      if (byHand) now.onShots(whole());
      return;
    }
    if (byHand) loop.press();
    const { shots, status } = await loop.step(picture, inSight(bw, bh, w, h), (marks) => mounted.current && latest.current.onMarks(marks.map((m) => ({ ...m, quad: onScreen(m.quad, bw, bh, w, h) }))));
    if (!mounted.current) return;
    latest.current.onStatus(status);
    const taking = shots.filter((shot) => shot.kind !== 'again');
    const pictures = taking.length ? shotsOfFrame(picture, taking.map((shot) => shot.quad)) : [];
    if (shots.length) latest.current.onShots(shots.map((shot) => ({ ...shot, ...pictures[taking.indexOf(shot)], auto: !byHand })));
    else if (byHand) latest.current.onShots(whole());
  }, []);

  const deliver = useCallback(
    async (frame) => {
      const t0 = Date.now();
      try {
        await look(frame);
        failures.current = 0;
      } catch {
        if (++failures.current >= TROUBLE) {
          failures.current = 0;
          if (mounted.current) latest.current.onLost();
        }
        await pause(300);
      } finally {
        frame.dispose();
        await pause(recognizer.ready ? loop.rest(Date.now() - t0) : 120);
        busy.setBlocking(false);
      }
    },
    [look, busy],
  );

  // Runs on the camera's own thread. While a picture is being looked at, the others are let go.
  const onFrame = useCallback(
    (frame) => {
      'worklet';
      if (busy.getBlocking()) {
        frame.dispose();
        return;
      }
      busy.setBlocking(true);
      try {
        scheduleOnRN(deliver, frame);
      } catch {
        frame.dispose();
        busy.setBlocking(false);
      }
    },
    [busy, deliver],
  );

  const frames = useFrameOutput({ targetResolution: CommonResolutions.FHD_16_9, pixelFormat: 'rgb', dropFramesWhileBusy: true, onFrame, onFrameDropped: nothing });
  const outputs = useRef([frames]);
  if (outputs.current[0] !== frames) outputs.current = [frames];

  return (
    <View style={{ flex: 1 }} onLayout={(e) => setLayout(e.nativeEvent.layout)}>
      {device ? (
        <Camera
          style={StyleSheet.absoluteFill}
          device={device}
          isActive={front && active}
          outputs={outputs.current}
          resizeMode="cover"
          // The phone lies flat over a table, where its own idea of which way up it is can't be trusted.
          orientationSource="interface"
          torchMode={started && device.hasTorch ? (torch ? 'on' : 'off') : undefined}
          onStarted={() => {
            setStarted(true);
            latest.current.onLive({ torch: device.hasTorch });
          }}
          onStopped={() => setStarted(false)}
          onError={() => latest.current.onProblem('failed')}
        />
      ) : null}
    </View>
  );
}
