import React from 'react';
import { Text, View } from 'react-native';
import { radius, useTheme } from '../theme';
import { whoIs } from './info';

export function Avatar({ user, size = 32 }) {
  const { c } = useTheme();
  return (
    <View aria-hidden style={{ width: size, height: size, borderRadius: radius.pill, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: c.onAccent, fontSize: size * 0.44, lineHeight: size * 0.6, fontWeight: '700' }}>{whoIs(user)[0].toUpperCase()}</Text>
    </View>
  );
}
