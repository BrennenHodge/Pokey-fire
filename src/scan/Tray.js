// The cards scanned in this session, over the bottom of the camera.
import React, { memo, useEffect, useRef } from 'react';
import { FlatList, Image, Pressable, Text, View } from 'react-native';
import { money, radius, space, tabular, type, useTheme, worthText } from '../theme';
import { Appear, CardImage, Icon, Skeleton, useStyles } from '../ui';
import { countText, foreignText } from './summary';

const TILE_W = 168;
const TILE_H = 64;
const PIC_W = 38;
const PIC_H = 53;
export const HEAD_HEIGHT = 48;
export const TRAY_HEIGHT = TILE_H + space.sm;
export const NOTE_HEIGHT = 44;
const MAX_W = 760;
const PAD = 5;

/** Where the newest card's picture sits in a tray whose top-left corner and width are given, in the same pixels. */
export function newestPicture({ left, top, width }) {
  return { x: left + Math.max(0, (width - MAX_W) / 2) + space.md + PAD, y: top + TRAY_HEIGHT - TILE_H + (TILE_H - PIC_H) / 2, w: PIC_W, h: PIC_H };
}

const styles = (c) => ({
  tray: { height: TRAY_HEIGHT, width: '100%', maxWidth: MAX_W, alignSelf: 'center', justifyContent: 'flex-end' },
  head: { height: HEAD_HEIGHT, width: '100%', maxWidth: MAX_W, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingLeft: space.lg, paddingRight: space.sm },
  total: { ...type.heading, ...tabular, color: c.text },
  count: { ...type.small, ...tabular, color: c.text },
  link: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.sm, borderRadius: radius.md },
  linkText: { ...type.label, color: c.text },
  pressed: { backgroundColor: c.soft },
  note: { height: NOTE_HEIGHT, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.md },
  noteText: { ...type.small, color: c.text, textAlign: 'center', flexShrink: 1 },
  strip: { paddingHorizontal: space.md, gap: space.sm },
  tile: { width: TILE_W, height: TILE_H, flexDirection: 'row', alignItems: 'center', gap: 10, padding: PAD, borderRadius: radius.md, backgroundColor: c.panel },
  text: { flex: 1, minWidth: 0 },
  name: { ...type.small, lineHeight: 17, fontWeight: '600', color: c.text },
  price: { ...type.small, ...tabular, lineHeight: 17, color: c.text, flexShrink: 1 },
  sub: { ...type.caption, color: c.muted },
  action: { color: c.accentText },
  copies: { position: 'absolute', right: 3, bottom: 3, minWidth: 24, height: 20, paddingHorizontal: 5, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.78)' },
  copiesText: { ...type.caption, ...tabular, lineHeight: 16, fontWeight: '700', color: '#ffffff' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});

const STATES = {
  check: { title: 'Which one?', note: 'Tap to choose' },
  none: { title: 'Not found', note: 'Tap to search' },
  waiting: { title: 'Waiting', note: 'Photo saved' },
  unsaved: { title: 'Not saved', note: 'Tap to try again' },
};

/** Whether the owner is being asked something. */
const asks = ({ status, choice }) => choice || status === 'check' || status === 'none' || status === 'unsaved';
export const isSettled = ({ status }) => status === 'saved' || status === 'looked';

/** What the owner is told about an entry: { title, price, note }. */
export function tileText(entry) {
  if (isSettled(entry)) {
    const price = worthText(entry.price, entry.estimate);
    return { title: entry.name, price, note: entry.choice ? 'Pick version' : entry.status === 'looked' ? 'Not added' : null };
  }
  const foreign = foreignText(entry);
  if (foreign) return { title: 'No price', price: null, note: 'Not in English' };
  if (entry.status === 'working') return { title: entry.name, price: null, note: null };
  return { ...STATES[entry.status], price: null };
}

/** A card's own picture once it's known, until then the photo. */
export function EntryPicture({ entry, width }) {
  const { c } = useTheme();
  const height = Math.round((width * PIC_H) / PIC_W);
  if (isSettled(entry) && entry.image) return <CardImage uri={entry.image} width={width} name={entry.name} eager style={{ height }} />;
  return <Image source={{ uri: entry.thumb }} accessibilityLabel="Your photo" resizeMode="cover" style={{ width, height, borderRadius: 4, backgroundColor: c.soft }} />;
}

const Tile = memo(function Tile({ entry, onPress }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const { title, price, note } = tileText(entry);
  const working = entry.status === 'working' || entry.busy;
  return (
    <Appear>
      <Pressable
        role="button"
        aria-label={working ? 'Reading a card' : [title, price, entry.copies > 1 && `${entry.copies} copies`, note].filter(Boolean).join(', ')}
        aria-busy={working}
        disabled={working}
        onPress={() => onPress(entry.id)}
        style={(p) => [s.tile, p.pressed && s.pressed]}
      >
        <View>
          <EntryPicture entry={entry} width={PIC_W} />
          {entry.copies > 1 ? (
            <View style={s.copies}>
              <Text style={s.copiesText}>{`×${entry.copies}`}</Text>
            </View>
          ) : null}
        </View>
        {working ? (
          <View style={[s.text, { gap: 6 }]}>
            {title ? (
              <Text style={s.name} numberOfLines={1}>
                {title}
              </Text>
            ) : (
              <Skeleton height={12} width="90%" />
            )}
            <Skeleton height={12} width="55%" />
          </View>
        ) : (
          <View style={s.text}>
            <Text style={s.name} numberOfLines={note ? 1 : 2}>
              {title}
            </Text>
            {price ? (
              <View style={s.line}>
                <Text style={s.price} numberOfLines={1}>
                  {price}
                </Text>
                {entry.status === 'saved' ? <Icon name="checkmark-circle" size={15} color={c.good} /> : null}
              </View>
            ) : null}
            {note ? (
              <Text style={[s.sub, asks(entry) && s.action]} numberOfLines={1}>
                {note}
              </Text>
            ) : null}
          </View>
        )}
      </Pressable>
    </Appear>
  );
});

export function TextButton({ label, onPress }) {
  const s = useStyles(styles);
  return (
    <Pressable role="button" onPress={onPress} style={(p) => [s.link, (p.pressed || p.hovered) && s.pressed]}>
      <Text style={s.linkText}>{label}</Text>
    </Pressable>
  );
}

/** What the session adds up to. totals: from trayTotals(); queue: from queueCounts(). */
export function TrayHead({ totals, queue, onQueue, onDone }) {
  const s = useStyles(styles);
  return (
    <View style={s.head}>
      {totals.cards + totals.looked ? (
        <Text style={s.total} numberOfLines={1}>
          {money(totals.total)}
        </Text>
      ) : null}
      <Text style={[s.count, { flex: 1 }]} numberOfLines={1}>
        {countText(totals)}
      </Text>
      {queue.look || queue.waiting ? <TextButton label={queue.look ? `${queue.look} to check` : `${queue.waiting} waiting`} onPress={onQueue} /> : null}
      {onDone ? <TextButton label="Done" onPress={onDone} /> : null}
    </View>
  );
}

/** What an empty tray says. action: [label, onPress] */
export function TrayNote({ text, action }) {
  const s = useStyles(styles);
  return (
    <View style={s.note}>
      <Text style={s.noteText} numberOfLines={2}>
        {text}
      </Text>
      {action ? <TextButton label={action[0]} onPress={action[1]} /> : null}
    </View>
  );
}

/** entries: from trayOf(). covered: something is shown in its place. */
export default function Tray({ entries, covered, onOpen }) {
  const s = useStyles(styles);
  const list = useRef(null);
  const offset = useRef(0);
  const newest = entries[0]?.id;

  // Bring the newest card into view, unless the owner has gone looking for an older one.
  useEffect(() => {
    if (offset.current > 0 && offset.current < TILE_W * 2) list.current?.scrollToOffset({ offset: 0, animated: true });
  }, [newest]);

  return (
    <View style={[s.tray, covered && { visibility: 'hidden', opacity: 0 }]}>
      <FlatList
        ref={list}
        horizontal
        data={entries}
        keyExtractor={(e) => e.id}
        renderItem={({ item }) => <Tile entry={item} onPress={onOpen} />}
        getItemLayout={(_, index) => ({ length: TILE_W + space.sm, offset: (TILE_W + space.sm) * index + space.md, index })}
        initialNumToRender={6}
        windowSize={5}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.strip}
        onScroll={(e) => {
          offset.current = e.nativeEvent.contentOffset.x;
        }}
        scrollEventThrottle={100}
        style={{ height: TILE_H, flexGrow: 0 }}
        role="list"
        aria-label="Cards scanned"
      />
    </View>
  );
}
