import React from 'react';
import { View } from 'react-native';
// Not from '@expo/vector-icons': that pulls every icon font (about 4 MB) into the build.
import createIconSet from '@expo/vector-icons/createIconSet';
import { useTheme } from '../theme';
// Ionicons, with only the icons used here: see scripts/build-icons.py.
import names from './icons/icons.json';
import font from './icons/icons.ttf';

const Glyph = createIconSet(names, 'icons', font);

export const loadIcons = () => Glyph.loadFont();

/** Decorative: the control around it carries the label. The box keeps its size while the font loads. */
export function Icon({ name, size = 22, color, style }) {
  const { c } = useTheme();
  return (
    <View aria-hidden style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }, style]}>
      <Glyph name={name} size={size} color={color || c.text} style={{ lineHeight: size }} />
    </View>
  );
}
