// Card artwork for the Android and iOS apps. The browser version (HoloCard.web.js) adds
// a foil tilt and shine; here the card is a clean rounded picture with a shadow.
import React, { useState } from 'react';
import { Image, Text, View } from 'react-native';

export default function HoloCard({ uri, preview, width, name, caption, interactive = false, style }) {
  const [failed, setFailed] = useState(false);
  const height = Math.round(width * (88 / 63));
  const radius = Math.max(4, Math.round(width * 0.045));
  const frame = {
    width,
    height,
    borderRadius: radius,
    backgroundColor: '#1d1d21',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  };
  const shadow = interactive
    ? { shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 10, borderRadius: radius }
    : { borderRadius: radius };
  return (
    <View style={[shadow, style]}>
      {uri && !failed ? (
        <Image source={{ uri }} style={frame} resizeMode="cover" accessibilityLabel={name} onError={() => setFailed(true)} />
      ) : (
        <View style={[frame, { alignItems: 'center', justifyContent: 'center', padding: width * 0.08, backgroundColor: '#2a1c15' }]}>
          <Text style={{ color: '#f5f5f5', fontWeight: '800', fontSize: 12, textAlign: 'center' }} numberOfLines={3}>
            {name}
          </Text>
          {caption && width >= 90 ? (
            <Text style={{ color: '#b9b9b9', fontSize: 11, textAlign: 'center', marginTop: 4 }} numberOfLines={2}>
              {caption}
            </Text>
          ) : null}
        </View>
      )}
    </View>
  );
}
