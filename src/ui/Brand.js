import React from 'react';
import { Text, View } from 'react-native';
import { useTheme } from '../theme';
import { Flame } from './Flame';

export function Brand({ size = 18 }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Flame size={Math.round(size * 1.4)} />
      <Text style={{ color: c.text, fontSize: size, fontWeight: '700', letterSpacing: -size * 0.025 }}>Poke Fire</Text>
    </View>
  );
}
