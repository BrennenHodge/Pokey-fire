// The value of a collection over time, as thin columns. The browser draws a line (ValueChart.web.js).
import React from 'react';
import { View } from 'react-native';
import { ORANGE } from '../theme';
import { plot } from './chart';

export default function ValueChart({ points, width, height, label }) {
  const drawn = plot(points, { width, height });
  if (!drawn) return null;
  return (
    <View role="img" aria-label={label} style={{ width, height }}>
      {drawn.dots.map((d) => (
        <View key={d.point.date} style={{ position: 'absolute', left: d.x - 1.5, top: d.y, width: 3, height: height - d.y, borderRadius: 2, backgroundColor: ORANGE }} />
      ))}
    </View>
  );
}
