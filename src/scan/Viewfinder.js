import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ORANGE } from '../theme';
import { STATUS_TEXT } from './analyze';

const COLORS = { search: '#ffffff', closer: ORANGE, steady: ORANGE, focus: ORANGE, capture: '#4ade80' };

const s = StyleSheet.create({
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  frame: { position: 'absolute', borderWidth: 3, borderRadius: 14 },
  hint: { position: 'absolute', bottom: 12, alignSelf: 'center', maxWidth: '92%', backgroundColor: '#000b', paddingVertical: 7, paddingHorizontal: 14, borderRadius: 20 },
  hintText: { color: '#fff', fontSize: 14, fontWeight: '700', textAlign: 'center' },
});

/** Guide frame and live instruction drawn over the camera. rect: guideRect() in layout pixels. */
export default function Viewfinder({ rect, status }) {
  return (
    <View style={[s.fill, { pointerEvents: 'none' }]}>
      {rect ? <View style={[s.frame, { left: rect.x, top: rect.y, width: rect.w, height: rect.h, borderColor: COLORS[status] }]} /> : null}
      <View style={s.hint} accessibilityLiveRegion="polite">
        <Text style={s.hintText}>{STATUS_TEXT[status]}</Text>
      </View>
    </View>
  );
}
