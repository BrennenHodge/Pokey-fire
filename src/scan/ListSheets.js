// The end of a session, and photos that still need something.
import React from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { money, radius, space, tabular, type, useTheme } from '../theme';
import { Button, IconButton, PriceText, Sheet, useStyles } from '../ui';
import { plural } from '../portfolio';
import { readingText } from './pipeline';
import { foreignText } from './summary';
import { EntryPicture, isSettled, tileText } from './Tray';

const styles = (c) => ({
  big: { ...type.display, ...tabular, color: c.text },
  muted: { ...type.small, color: c.muted },
  heading: { ...type.label, color: c.text },
  row: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: space.md, marginHorizontal: -space.sm, paddingHorizontal: space.sm, borderRadius: radius.md },
  pressed: { backgroundColor: c.soft },
  text: { flex: 1, minWidth: 0 },
  name: { ...type.label, color: c.text },
  pic: { width: 40, height: 56, borderRadius: 3, backgroundColor: c.soft },
});

/** What was scanned. tray: from trayOf(). */
export function SummarySheet({ tray, totals, onOpen, onCollection, onDone, onClose }) {
  const s = useStyles(styles);
  const settled = tray.filter(isSettled).sort((a, b) => (b.price ?? 0) * b.copies - (a.price ?? 0) * a.copies);
  const sections = [
    ['To check', [...tray.filter((e) => e.status === 'check' || e.status === 'none' || e.status === 'unsaved'), ...settled.filter((e) => e.choice)]],
    ['Added', settled.filter((e) => e.status === 'saved' && !e.choice)],
    ['Looked up', settled.filter((e) => e.status === 'looked' && !e.choice)],
  ].filter(([, entries]) => entries.length);
  const { cards, looked } = totals;
  const busy = tray.filter((e) => e.status === 'working').length;
  const waiting = tray.filter((e) => e.status === 'waiting').length;
  const notes = [(cards || !looked) && `${plural(cards, 'card')} added`, looked && `${looked.toLocaleString('en-US')} looked up`, busy && `${busy} still being read`, waiting && `${plural(waiting, 'photo')} waiting`, totals.unpriced && `${totals.unpriced} with no price yet`].filter(Boolean);

  const row = (entry) => {
    const { title, note } = tileText(entry);
    const of = entry.item ?? entry.card;
    const where = of ? [of.setName ?? of.set?.name, of.number && `#${of.number}`].filter(Boolean).join(' · ') : null;
    return (
      <Pressable key={entry.id} role="button" onPress={() => onOpen(entry.id)} style={(p) => [s.row, (p.pressed || p.hovered) && s.pressed]}>
        <EntryPicture entry={entry} width={40} />
        <View style={s.text}>
          <Text style={s.name} numberOfLines={1}>
            {title}
          </Text>
          <Text style={s.muted} numberOfLines={1}>
            {entry.status === 'looked' && !entry.choice ? where : note ?? where}
          </Text>
        </View>
        {isSettled(entry) ? (
          <View style={{ alignItems: 'flex-end' }}>
            <PriceText value={entry.price} estimate={entry.estimate} size={15} />
            {entry.copies > 1 ? <Text style={[s.muted, tabular]}>{`× ${entry.copies}`}</Text> : null}
          </View>
        ) : null}
      </Pressable>
    );
  };

  return (
    <Sheet
      title="This session"
      onClose={onClose}
      footer={
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button secondary label="Collection" onPress={onCollection} style={{ flex: 1 }} />
          <Button label="Done" onPress={onDone} style={{ flex: 1 }} />
        </View>
      }
    >
      <View>
        <Text style={s.big}>{money(totals.total)}</Text>
        <Text style={s.muted}>{notes.join(' · ')}</Text>
      </View>
      {sections.map(([title, entries]) => (
        <View key={title}>
          {sections.length > 1 || title === 'To check' ? <Text style={s.heading}>{title === 'To check' ? `${entries.length} to check` : title}</Text> : null}
          {entries.map(row)}
        </View>
      ))}
    </Sheet>
  );
}

const placeOf = (card) => [card.set?.name ?? card.setName, card.number && `#${card.number}`].filter(Boolean).join(' · ');

/**
 * Photos from this session or earlier ones that need the owner, or a connection. queue: from queueOf().
 * onRetry: asks about the waiting ones now, if that can be done.
 */
export function QueueSheet({ queue, waiting, onRetry, onChoose, onSearch, onDiscard, onClose }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const look = queue.filter((q) => q.status === 'check' || q.status === 'none');
  const later = queue.filter((q) => q.status === 'waiting');
  const row = (q) => {
    const matches = q.status === 'check' ? q.matches : [];
    const only = matches.length === 1 ? matches[0] : null;
    return (
      <View key={q.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Pressable role="button" onPress={() => onSearch(q)} style={(p) => [s.row, { flex: 1, minWidth: 0 }, (p.pressed || p.hovered) && s.pressed]}>
          <Image source={{ uri: q.thumb ?? q.image }} accessibilityLabel="Your photo" resizeMode="cover" style={s.pic} />
          <View style={s.text}>
            <Text style={s.name} numberOfLines={1}>
              {matches[0]?.name ?? (readingText(q.reading) || (q.status === 'none' ? 'Not found' : 'Not read yet'))}
            </Text>
            <Text style={s.muted} numberOfLines={1}>
              {only ? placeOf(only) : matches.length ? `${matches.length} possible cards` : foreignText(q) ?? 'Tap to search'}
            </Text>
          </View>
        </Pressable>
        {only ? <IconButton icon="checkmark" label={`Yes, ${only.name}`} onPress={() => onChoose(q, only)} /> : null}
        <IconButton icon="close" label="Throw this photo away" color={c.muted} onPress={() => onDiscard(q)} />
      </View>
    );
  };
  return (
    <Sheet title={look.length ? 'Needs a look' : 'Waiting'} onClose={onClose}>
      {look.length ? <View>{look.map(row)}</View> : null}
      {later.length ? (
        <View style={{ gap: space.xs }}>
          <Text style={s.heading}>{plural(later.length, 'photo')} waiting</Text>
          <Text style={s.muted}>{waiting}</Text>
          <View>{later.map(row)}</View>
          {onRetry ? <Button secondary label="Try again now" onPress={onRetry} /> : null}
        </View>
      ) : null}
      {look.length || later.length ? null : <Text style={s.muted}>That’s all of them.</Text>}
    </Sheet>
  );
}

/** A photo nothing was found for. */
export function NotFoundSheet({ entry, onSearch, onRetake, onKeep, onClose }) {
  const s = useStyles(styles);
  const read = readingText(entry.reading);
  const foreign = foreignText(entry);
  const keeps = foreign && entry.reading.name;
  return (
    <Sheet
      title={foreign ? 'No price' : 'Not found'}
      onClose={onClose}
      footer={
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button secondary label="Retake" onPress={onRetake} style={{ flex: 1 }} />
          {foreign && !keeps ? null : <Button label={keeps ? 'Keep it' : 'Search'} onPress={keeps ? onKeep : onSearch} style={{ flex: 1 }} />}
        </View>
      }
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
        <EntryPicture entry={entry} width={88} />
        <View style={[s.text, { gap: space.xs }]}>
          <Text style={s.name}>{foreign ? `${foreign}.` : entry.reason === 'not-a-card' ? 'That doesn’t look like a Pokémon card.' : 'We couldn’t tell which card this is.'}</Text>
          <Text style={s.muted}>{foreign ? 'We only price English and Japanese cards. You can keep it in your collection without a price.' : read ? `It looks like it says “${read}”.` : 'Less glare and a closer picture usually help.'}</Text>
        </View>
      </View>
    </Sheet>
  );
}
