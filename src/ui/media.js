import React, { useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { money, tabular, type, useTheme } from '../theme';
import { Pulse } from './Appear';
import { CardPicture } from './CardPicture';
import { Icon } from './Icon';
import { usePicture } from './usePicture';

/** A card's artwork at the real card proportions. `eager` loads it right away (the main picture on a page). */
export function CardImage({ uri: wanted, width, name, eager, style }) {
  const { c } = useTheme();
  const [loaded, setLoaded] = useState(null);
  const { uri, onError } = usePicture(wanted);
  const box = { width, height: Math.round(width * (88 / 63)), borderRadius: Math.round(width * 0.045), overflow: 'hidden', alignItems: 'center', justifyContent: 'center' };
  if (!uri) {
    return (
      <View role="img" aria-label={name || 'Card'} style={[box, { backgroundColor: c.soft, padding: 6, gap: 4 }, style]}>
        <Icon name="image-outline" size={Math.max(16, Math.round(width / 4))} color={c.muted} />
        {name && width >= 88 ? (
          <Text numberOfLines={2} style={{ ...type.caption, color: c.muted, textAlign: 'center' }}>
            {name}
          </Text>
        ) : null}
      </View>
    );
  }
  return (
    <View style={[box, loaded !== uri && { backgroundColor: c.soft }, style]}>
      <CardPicture uri={uri} name={name} eager={eager} onLoad={() => setLoaded(uri)} onError={onError} />
    </View>
  );
}

/** A price in strong, even-width digits. `estimate` marks a converted or non-market price. */
export function PriceText({ value, estimate, size = 16, color, style }) {
  const { c } = useTheme();
  const base = { fontSize: size, lineHeight: Math.round(size * 1.2), fontWeight: '700', letterSpacing: size >= 24 ? -size * 0.025 : 0, color: color || c.text, ...tabular };
  if (value == null || Number.isNaN(value)) {
    return <Text style={[base, { fontSize: Math.min(size, 16), fontWeight: '500', letterSpacing: 0, color: c.muted }, style]}>No price</Text>;
  }
  return (
    <Text style={[base, style]}>
      {estimate ? <Text style={{ fontSize: Math.max(12, size * 0.8), fontWeight: '500', letterSpacing: 0, color: c.muted }}>About </Text> : null}
      {money(value)}
    </Text>
  );
}

export function Skeleton({ width = '100%', height = 16, radius = 8, style }) {
  const { c } = useTheme();
  return <Pulse style={[{ width, height, borderRadius: radius, backgroundColor: c.soft }, style]} />;
}

export function Spinner({ size = 'small', label = 'Loading', color, style }) {
  const { c } = useTheme();
  return <ActivityIndicator aria-label={label} size={size} color={color || c.accentText} style={style} />;
}
