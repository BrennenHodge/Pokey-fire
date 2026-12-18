import React from 'react';
import { Text } from 'react-native';
import { money, tabular, useTheme } from '../theme';
import { useCountUp } from './motion';

// Bold system digits run about 0.6em wide; shrink the total until it fits on its line.
const sizeFor = (text, room, max) => Math.max(26, Math.min(max, Math.floor(room / (text.length * 0.6))));

/** A big amount that counts up to its value. `fixed` shows another amount instead, straight away. */
export default function Total({ value, fixed, room, max = 48 }) {
  const { c } = useTheme();
  const counted = useCountUp(value);
  const size = sizeFor(money(value), room, max);
  return (
    <Text
      aria-label={`Total value ${money(value)}`}
      numberOfLines={1}
      style={{ ...tabular, color: c.text, fontSize: size, lineHeight: Math.round(size * 1.12), fontWeight: '700', letterSpacing: -size * 0.03, opacity: counted == null ? 0 : 1 }}
    >
      {money(fixed ?? counted ?? value)}
    </Text>
  );
}
