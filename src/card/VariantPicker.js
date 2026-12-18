import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { findVariant } from '../../shared/variants.js';
import { radius, space, tabular, type } from '../theme';
import { useStyles } from '../ui';
import { priceText } from './cardPage';

const styles = (c) => ({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: { minHeight: 56, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: c.line, backgroundColor: c.panel, justifyContent: 'center', gap: 1 },
  hover: { borderColor: c.field },
  on: { backgroundColor: c.soft, borderColor: c.soft },
  label: { ...type.small, lineHeight: 18, fontWeight: '500', color: c.muted },
  price: { ...type.small, lineHeight: 18, ...tabular, color: c.muted },
  strong: { color: c.text, fontWeight: '700' },
});

const MIN_TILE = 148;

/**
 * Every printing of a card with its price. `suggested` is the printing a scan read off the photo;
 * `owned` is how many copies of each the owner has, { [key]: number }.
 */
export default function VariantPicker({ variants, value, onChange, suggested, owned = {} }) {
  const s = useStyles(styles);
  const [width, setWidth] = useState(0);
  const columns = Math.max(1, Math.min(variants.length === 4 ? 2 : variants.length, Math.floor((width + space.sm) / (MIN_TILE + space.sm)) || 2, 3));
  // A column short of the full width until the grid has been measured, so tiles never overflow.
  const tile = width ? Math.floor((width - space.sm * (columns - 1)) / columns) : '48%';
  const scanned = findVariant(variants, suggested)?.key;
  return (
    <View role="radiogroup" aria-label="Printing" style={s.grid} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {variants.map((v) => {
        const on = v.key === value;
        const extra = owned[v.key] ? `own ${owned[v.key].toLocaleString('en-US')}` : v.key === scanned ? 'scanned' : null;
        return (
          <Pressable key={v.key} role="radio" aria-checked={on} onPress={() => onChange(v.key)} style={(p) => [s.tile, { width: tile }, p.hovered && s.hover, (on || p.pressed) && s.on]}>
            <Text style={[s.label, on && s.strong]} numberOfLines={2}>
              {v.label}
            </Text>
            <Text style={[s.price, on && s.strong]} numberOfLines={2}>
              {[priceText(v), extra].filter(Boolean).join(' · ')}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
