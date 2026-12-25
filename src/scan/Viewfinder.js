// What's drawn over the camera: an outline round every card it sees, what each is worth, and a word about what's going on.
import React, { useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { worthText } from '../theme';
import { Icon } from '../ui';
import { Flash } from './Celebrate';

export const STATUS_TEXT = {
  starting: 'Starting camera',
  loading: 'Getting the scanner ready',
  blind: 'Fill the screen with one card, then tap the button',
  search: 'Point at your cards',
  dark: 'A bit more light would help',
  closer: 'Move closer',
  still: 'Hold still',
  reading: 'Reading',
  next: 'Got it',
  tap: 'Tap the button to scan',
};

const WHITE = '#ffffff';
const GREEN = '#4ade80';
const LINE = 3;

const s = StyleSheet.create({
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden', pointerEvents: 'none' },
  edge: { position: 'absolute', height: LINE, borderRadius: LINE / 2, boxShadow: '0px 0px 4px rgba(0,0,0,0.55)' },
  tagBox: { position: 'absolute', width: 160, height: 32, alignItems: 'center', justifyContent: 'center' },
  tag: { height: 30, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, borderRadius: 15, backgroundColor: 'rgba(0,0,0,0.78)' },
  tagText: { color: WHITE, fontSize: 15, lineHeight: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
  pillRow: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  pill: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 6, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.72)' },
  text: { color: WHITE, fontSize: 15, lineHeight: 20, fontWeight: '600', textAlign: 'center' },
});

/** The outlines change many times a second, so they're kept out of the page's own state. */
export function createMarks() {
  let list = [];
  const listeners = new Set();
  return {
    get: () => list,
    set(next) {
      if (!next.length && !list.length) return;
      list = next;
      listeners.forEach((fn) => fn());
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

/** What to write on a card. entry: what it became in the tray, if it has yet. asked: a photo of it went to the server. */
export function tagText(entry, asked) {
  if (!entry) return null;
  if (entry.status === 'working') return asked ? 'Checking' : null;
  if (entry.status === 'saved' || entry.status === 'looked') return worthText(entry.price, entry.estimate);
  return { check: 'Which one?', none: 'Not found', waiting: 'Saved for later', unsaved: 'Not saved' }[entry.status] ?? null;
}

/** An outline through four corners. */
export function Outline({ quad, color }) {
  return quad.map(([x, y], i) => {
    const [x2, y2] = quad[(i + 1) % 4];
    const length = Math.hypot(x2 - x, y2 - y) + LINE;
    return <View key={i} style={[s.edge, { width: length, left: (x + x2 - length) / 2, top: (y + y2 - LINE) / 2, backgroundColor: color, transform: [{ rotate: `${Math.atan2(y2 - y, x2 - x)}rad` }] }]} />;
  });
}

export function Tag({ x, y, text, done }) {
  return (
    <View style={[s.tagBox, { left: x - 80, top: y - 16 }]}>
      <View style={[s.tag, !text && { paddingHorizontal: 5 }]}>
        {done ? <Icon name="checkmark-circle" size={20} color={GREEN} /> : null}
        {text ? (
          <Text style={s.tagText} numberOfLines={1}>
            {text}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** marks: from createMarks(), filled by the camera. tray: from trayOf(). */
function Outlines({ marks, tray }) {
  const list = useSyncExternalStore(marks.subscribe, marks.get, marks.get);
  return list.map(({ id, ref, state, quad }) => {
    const entry = ref ? tray.find((e) => e.marks?.includes(ref)) : null;
    const settled = entry?.status === 'saved' || entry?.status === 'looked';
    const done = settled || state === 'done';
    const text = tagText(entry, state === 'asked');
    return (
      <React.Fragment key={id}>
        <Outline quad={quad} color={done ? GREEN : WHITE} />
        {done || text ? <Tag x={quad.reduce((n, p) => n + p[0], 0) / 4} y={quad.reduce((n, p) => n + p[1], 0) / 4} text={text} done={done} /> : null}
      </React.Fragment>
    );
  });
}

/**
 * area: the part of the camera that isn't covered, { x, y, w, h }. status: a key of STATUS_TEXT. progress: 0..1, while loading.
 * flashes: how many pictures the owner has taken with the button. covered: something's over the bottom of the area.
 */
export default function Viewfinder({ area, marks, tray, status, progress, flashes, covered }) {
  if (!area) return null;
  const text = status === 'loading' && progress > 0 ? `${STATUS_TEXT.loading} (${Math.round(progress * 100)}%)` : STATUS_TEXT[status];
  return (
    <View style={s.fill}>
      <Outlines marks={marks} tray={tray} />
      {flashes ? <Flash key={flashes} /> : null}
      <View style={[s.pillRow, covered ? { top: area.y + 12 } : { top: area.y + area.h - 52 }]}>
        <View style={s.pill}>
          <Text style={[s.text, status === 'next' && { color: GREEN }]}>{text}</Text>
        </View>
      </View>
    </View>
  );
}
