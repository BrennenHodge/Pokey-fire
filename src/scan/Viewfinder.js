import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Flash, Found } from './Celebrate';

export const STATUS_TEXT = {
  starting: 'Starting camera',
  search: 'Fit a card in the frame',
  dark: 'A bit more light would help',
  closer: 'Move closer',
  steady: 'Hold still',
  focus: 'Focusing',
  got: 'Got it',
  next: 'Next card',
  missed: 'Couldn’t read that one',
  tap: 'Tap the shutter',
  manual: 'Tap the shutter',
  binder: 'Fit the page, then tap the shutter',
  empty: 'No cards in those pockets',
};

const WHITE = '#ffffff';
const GREEN = '#4ade80';
const CORNER = 30;

const s = StyleSheet.create({
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden', pointerEvents: 'none' },
  // The shadow darkens everything outside the frame.
  frame: { position: 'absolute', borderRadius: 14, boxShadow: '0px 0px 0px 2000px rgba(0,0,0,0.42)' },
  corner: { position: 'absolute', width: CORNER, height: CORNER },
  line: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.45)' },
  pillRow: { position: 'absolute', alignItems: 'center' },
  pill: { height: 32, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.72)' },
  got: { backgroundColor: 'rgba(22,163,74,0.94)' },
  text: { color: WHITE, fontSize: 15, lineHeight: 20, fontWeight: '600' },
});

const CORNERS = [
  { top: -2, left: -2, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 16 },
  { top: -2, right: -2, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 16 },
  { bottom: -2, right: -2, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 16 },
  { bottom: -2, left: -2, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 16 },
];

export const Corners = ({ color }) => CORNERS.map((corner, i) => <View key={i} style={[s.corner, corner, { borderColor: color }]} />);

/**
 * The frame drawn over the camera. rect: guideRect() in layout pixels; taken: how many pictures so far; covered: something's
 * over its bottom edge; found: { key, price } when a card has just been found.
 */
export default function Viewfinder({ rect, status, binder, taken, covered, found }) {
  if (!rect) return null;
  const color = status === 'got' || status === 'next' ? GREEN : WHITE;
  return (
    <View style={s.fill}>
      <View style={[s.frame, { left: rect.x, top: rect.y, width: rect.w, height: rect.h }]}>
        {binder
          ? [1, 2].flatMap((n) => [
              <View key={`v${n}`} style={[s.line, { top: 0, bottom: 0, width: 1, left: (rect.w * n) / 3 }]} />,
              <View key={`h${n}`} style={[s.line, { left: 0, right: 0, height: 1, top: (rect.h * n) / 3 }]} />,
            ])
          : null}
        <Corners color={color} />
      </View>
      {taken ? <Flash key={taken} /> : null}
      {found ? <Found key={found.key} rect={rect} price={found.price} /> : null}
      <View style={[s.pillRow, { left: rect.x - 60, width: rect.w + 120, top: covered ? rect.y + 10 : rect.y + rect.h - 16 }]}>
        <View style={[s.pill, status === 'got' && s.got]}>
          <Text style={s.text}>{STATUS_TEXT[status]}</Text>
        </View>
      </View>
    </View>
  );
}
