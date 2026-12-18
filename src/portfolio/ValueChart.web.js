// The value of a collection over time. Slide along it to read a day.
import React, { useMemo, useRef, useState } from 'react';
import { ORANGE, useTheme } from '../theme';
import { nearest, plot } from './chart';

/** `onScrub(point | null)` is told which day the pointer is on. Draws nothing with fewer than two points. */
export default function ValueChart({ points, width, height, label, onScrub }) {
  const { c } = useTheme();
  const drawn = useMemo(() => plot(points, { width, height }), [points, width, height]);
  const [dot, setDot] = useState(null);
  const box = useRef(null);
  if (!drawn) return null;

  const pick = (next) => {
    if (next === dot) return;
    setDot(next);
    onScrub?.(next?.point ?? null);
  };
  const track = (e) => pick(nearest(drawn.dots, e.clientX - box.current.getBoundingClientRect().left));
  const leave = () => pick(null);
  const end = drawn.dots.at(-1);
  const shown = dot ?? end;

  return (
    <svg
      ref={box}
      role="img"
      aria-label={label}
      width={width}
      height={height}
      onPointerMove={track}
      onPointerDown={track}
      onPointerUp={(e) => e.pointerType !== 'mouse' && leave()}
      onPointerLeave={leave}
      onPointerCancel={leave}
      style={{ display: 'block', touchAction: 'pan-y', cursor: 'crosshair' }}
    >
      <path d={drawn.area} fill={ORANGE} opacity={0.1} />
      <path d={drawn.line} fill="none" stroke={ORANGE} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      {dot ? <line x1={dot.x} x2={dot.x} y1={0} y2={height} stroke={c.field} strokeWidth={1} /> : null}
      <circle cx={shown.x} cy={shown.y} r={4.5} fill={ORANGE} stroke={c.bg} strokeWidth={2} />
    </svg>
  );
}
