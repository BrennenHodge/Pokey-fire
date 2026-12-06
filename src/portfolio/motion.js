import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** null until the system setting is known, then true or false. */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(null);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (v) => live && setReduced(Boolean(v)),
      () => live && setReduced(false),
    );
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => setReduced(Boolean(v)));
    return () => {
      live = false;
      sub?.remove?.();
    };
  }, []);
  return reduced;
}

/** A number that rolls from its last value to the new one. Returns null until ready. */
export function useCountUp(value, duration = 900) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(null);
  const from = useRef(0);
  useEffect(() => {
    if (reduced === null) return undefined;
    if (reduced || from.current === value) {
      from.current = value;
      setShown(value);
      return undefined;
    }
    const start = from.current;
    const began = Date.now();
    let frame;
    const tick = () => {
      const t = Math.min(1, (Date.now() - began) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(start + (value - start) * eased);
      if (t < 1) frame = requestAnimationFrame(tick);
      else from.current = value;
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      from.current = value;
    };
  }, [value, reduced, duration]);
  return shown;
}
