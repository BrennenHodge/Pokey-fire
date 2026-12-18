// A soft wash of colour behind the fan of cards, taken from the picture of the best one.
import React from 'react';

export default function Wash({ uri, dark }) {
  if (!uri) return null;
  return (
    <img
      key={uri}
      src={uri}
      alt=""
      aria-hidden
      draggable={false}
      data-fx="fade"
      style={{ position: 'absolute', left: '12%', top: '4%', width: '76%', height: '88%', objectFit: 'cover', filter: 'blur(44px) saturate(1.6)', opacity: dark ? 0.4 : 0.45, pointerEvents: 'none' }}
    />
  );
}
