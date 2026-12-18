import React from 'react';

/** The price line, the wash of colour under it, and nothing else. */
export function ChartLine({ dots, width, height, floor, color }) {
  const line = dots.map((d, i) => `${i ? 'L' : 'M'}${d.x.toFixed(1)} ${d.y.toFixed(1)}`).join('');
  return (
    <svg width={width} height={height} aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
      <path d={`${line}L${dots.at(-1).x.toFixed(1)} ${floor}L${dots[0].x.toFixed(1)} ${floor}Z`} fill={color} opacity="0.1" />
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
