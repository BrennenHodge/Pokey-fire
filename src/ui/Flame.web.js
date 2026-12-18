import React from 'react';

// The flame from the app icon (assets/icon.svg).
export const Flame = ({ size }) => (
  <svg width={size * 0.58} height={size} viewBox="196 148 120 208" aria-hidden="true" style={{ display: 'block', flexShrink: 0 }}>
    <path fill="#ff5a1f" d="M256 150c18 36 58 62 58 122c0 46-27 82-58 82s-58-36-58-82c0-34 16-54 30-72c2 22 10 36 22 42c-6-34-6-62 6-92z" />
    <path fill="#ffd9a0" d="M256 262c10 18 26 30 26 54c0 20-12 34-26 34s-26-14-26-34c0-16 8-26 14-34c2 10 6 16 12 18c-3-14-3-26 0-38z" />
  </svg>
);
