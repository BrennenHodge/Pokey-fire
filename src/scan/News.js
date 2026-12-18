// What was just scanned, in place of the tray for a moment. It never has to be answered.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { radius, space, tabular, type, useTheme, worthText } from '../theme';
import { priceText } from '../card/cardPage';
import { Appear, CardImage, Chip, IconButton, useStyles } from '../ui';
import { foreignText } from './summary';
import { EntryPicture, isSettled, TextButton } from './Tray';

const STAYS = { saved: 7000, choice: 14000, looked: 14000, again: 7000, check: 25000, none: 8000, waiting: 5000, unsaved: 10000 };
const ENOUGH = 8; // printings offered here; the tile has the rest
const DOUBLE_TAP_MS = 600;

const styles = (c) => ({
  box: { width: '100%', maxWidth: 520, alignSelf: 'center', borderRadius: radius.lg, backgroundColor: c.raised, boxShadow: c.lift, overflow: 'hidden' },
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingLeft: 10, paddingRight: space.xs, paddingVertical: 6 },
  text: { flex: 1, minWidth: 0 },
  title: { ...type.label, color: c.text },
  sub: { ...type.small, ...tabular, lineHeight: 18, color: c.muted },
  chips: { flexDirection: 'row', gap: space.sm, paddingHorizontal: 10, paddingBottom: space.sm },
  matches: { flexDirection: 'row', gap: space.sm, paddingHorizontal: 10, paddingBottom: 6 },
  match: { flex: 1, minWidth: 0, maxWidth: 88, alignItems: 'center' },
  matchText: { ...type.caption, maxWidth: '100%', color: c.muted, textAlign: 'center' },
});

/**
 * entry: from trayOf(); kind: what happened to it ('saved' | 'choice' | 'looked' | 'again' | 'check' | 'none' | 'waiting' | 'unsaved').
 * waiting: why photos are waiting.
 */
export default function News({ entry, kind, waiting, onUndo, onAdd, onAnother, onVariant, onChoose, onKeep, onSearch, onRetake, onOpen, onClose }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const close = useRef(onClose);
  const [width, setWidth] = useState(0);
  const [asked] = useState(entry.choice); // answering leaves the printings there, so a second tap lands on them too
  // What it says has just changed under the owner's finger, so the second tap of a double tap isn't meant for it.
  const since = useMemo(() => Date.now(), [entry.status, kind]);
  const meant = (act) => (...args) => (Date.now() - since < DOUBLE_TAP_MS ? null : act(...args));
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const timer = setTimeout(() => close.current(), STAYS[kind]);
    return () => clearTimeout(timer);
  }, [entry.id, kind, entry.copies]);

  const each = Math.min(52, Math.floor((width - 20 - space.sm * 4) / 5));

  if (isSettled(entry)) {
    const variants = kind !== 'again' && asked && entry.copies === 1 ? entry.card.prices?.variants ?? [] : [];
    const details = [worthText(entry.price, entry.estimate), entry.label, entry.copies > 1 && `× ${entry.copies}`];
    const [label, act] = kind === 'again' ? ['Add another', onAnother] : entry.status === 'looked' ? ['Add', onAdd] : ['Undo', onUndo];
    return (
      <Appear style={s.box}>
        <View style={s.row}>
          <EntryPicture entry={entry} width={36} />
          <Pressable role="button" aria-label={`Details of ${entry.name}`} onPress={meant(onOpen)} style={s.text}>
            <Text style={s.title} numberOfLines={1}>
              {entry.name}
            </Text>
            <Text style={s.sub} numberOfLines={1}>
              {kind === 'again' ? 'Already scanned' : details.filter(Boolean).join(' · ')}
            </Text>
          </Pressable>
          <TextButton label={label} onPress={meant(act)} />
        </View>
        {variants.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
            {variants.slice(0, ENOUGH).map((v) => (
              <Chip key={v.key} label={v.label} sub={priceText(v)} selected={v.key === entry.variant} onPress={meant(() => onVariant(v.key))} />
            ))}
          </ScrollView>
        ) : null}
      </Appear>
    );
  }

  if (kind === 'check') {
    return (
      <Appear style={s.box} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <View style={[s.row, { minHeight: 44, paddingLeft: space.lg, paddingVertical: 0 }]}>
          <Text style={[s.title, { flex: 1 }]}>{entry.matches.length > 1 ? 'Is it one of these?' : 'Is it this one?'}</Text>
          <TextButton label={entry.matches.length > 1 ? 'None' : 'No'} onPress={meant(onSearch)} />
          <IconButton icon="close" label="Decide later" color={c.muted} onPress={onClose} style={{ marginLeft: -space.sm }} />
        </View>
        {width ? (
          <View style={s.matches}>
            {entry.matches.map((card) => (
              <Pressable key={card.id} role="button" aria-label={`${card.name}, ${card.set?.name ?? card.setName} ${card.number}`} onPress={meant(() => onChoose(card))} style={(p) => [s.match, p.pressed && { opacity: 0.6 }]}>
                <CardImage uri={card.imageSmall ?? card.image} width={each} name={card.name} eager />
                <Text style={s.matchText} numberOfLines={1}>
                  {card.set?.name ?? card.setName}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </Appear>
    );
  }

  const foreign = foreignText(entry);
  const say = {
    none: foreign ? { title: foreign, sub: 'We can’t price it', actions: entry.reading.name ? [['Keep it', onKeep]] : null } : { title: entry.reason === 'not-a-card' ? 'That doesn’t look like a card' : 'Couldn’t tell which card that is', actions: [['Retake', onRetake], ['Search', onSearch]] },
    waiting: { title: 'Photo saved', sub: waiting },
    unsaved: { title: 'That card wasn’t saved', sub: entry.message, actions: [['Try again', onOpen]] },
  }[kind];
  return (
    <Appear style={s.box}>
      <View style={[s.row, { paddingLeft: space.lg }]}>
        <View style={s.text}>
          <Text style={s.title}>{say.title}</Text>
          {say.sub ? <Text style={s.sub}>{say.sub}</Text> : null}
        </View>
        {say.actions ? say.actions.map(([label, act]) => <TextButton key={label} label={label} onPress={meant(act)} />) : <IconButton icon="close" label="Dismiss" color={c.muted} onPress={onClose} />}
      </View>
    </Appear>
  );
}
