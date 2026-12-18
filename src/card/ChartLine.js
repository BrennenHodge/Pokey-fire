// The apps have no SVG, so the line is drawn as thin turned boxes, one per stretch.
import React from 'react';
import { View } from 'react-native';

export function ChartLine({ dots, color }) {
  return dots.slice(1).map((to, i) => {
    const from = dots[i];
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const turn = Math.atan2(to.y - from.y, to.x - from.x);
    return (
      <View
        key={to.date}
        pointerEvents="none"
        style={{ position: 'absolute', left: (from.x + to.x - length) / 2 - 1, top: (from.y + to.y) / 2 - 1, width: length + 2, height: 2, borderRadius: 1, backgroundColor: color, transform: [{ rotate: `${turn}rad` }] }}
      />
    );
  });
}
