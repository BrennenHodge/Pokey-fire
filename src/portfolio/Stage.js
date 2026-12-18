// The showpiece at the top of a collection: the most valuable cards, fanned out like a hand.
import React from 'react';
import { View } from 'react-native';
import { useTheme } from '../theme';
import CardFan from './CardFan';
import Wash from './Wash';

export default function Stage({ items, width, cardWidth, onOpen }) {
  const { dark } = useTheme();
  if (!items.length) return null;
  return (
    <View style={{ alignItems: 'center', zIndex: -1 }}>
      <Wash uri={items[0].image} dark={dark} />
      <CardFan items={items} width={width} cardWidth={cardWidth} onOpen={onOpen} />
    </View>
  );
}
