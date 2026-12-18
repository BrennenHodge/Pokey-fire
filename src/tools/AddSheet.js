// Adding cards to a stack, one after another: from the whole catalogue or from the owner's collection.
import React, { useMemo, useRef, useState } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';
import { CardRow, CardRowSkeleton } from '../card/CardRow';
import { cardCount } from '../collection';
import { fetchPrices, usePrices } from '../livePrices';
import { plural } from '../portfolio';
import { arrange } from '../portfolio/arrange';
import { useCardSearch } from '../sets/useCardSearch';
import { useItems } from '../store';
import { money, radius, space, tabular, type, useTheme } from '../theme';
import { Button, IconButton, Segmented, Sheet, TextField, useStyles } from '../ui';
import { stackTotal } from '../value/trade';
import { lineFromItem, lineFromSearch, unusedScans, usedScans } from './showState';

const SHOWN = 25;

const SOURCES = [
  { key: 'en', label: 'English' },
  { key: 'ja', label: 'Japanese' },
  { key: 'mine', label: 'My cards' },
];

const styles = (c) => ({
  note: { ...type.small, color: c.muted, textAlign: 'center', paddingVertical: space.xl },
  count: { minWidth: 32, height: 32, borderRadius: radius.pill, paddingHorizontal: space.sm, marginLeft: space.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: c.soft },
  countText: { ...type.label, ...tabular, color: c.text },
});

function Count({ n }) {
  const s = useStyles(styles);
  if (!n) return null;
  return (
    <View role="img" aria-label={`${n} added`} style={s.count}>
      <Text style={s.countText}>{n}</Text>
    </View>
  );
}

function Found({ text, lang, lines, onAdd }) {
  const s = useStyles(styles);
  const search = useCardSearch(text, lang);
  const rows = useMemo(() => search.results.slice(0, SHOWN), [search.results]);
  const prices = usePrices(useMemo(() => rows.map((r) => r.id), [rows]), { delay: 150 });

  async function pick(card) {
    const variants = prices.get(card.id) ?? (await fetchPrices([card.id]).catch(() => new Map())).get(card.id);
    onAdd([lineFromSearch(card, variants)]);
  }
  const added = (id) => lines.reduce((sum, l) => sum + (l.id.startsWith(`${id}~`) ? l.quantity : 0), 0);

  if (search.error) {
    return (
      <View>
        <Text style={s.note}>{search.error}</Text>
        <Button secondary label="Try again" onPress={search.retry} />
      </View>
    );
  }
  if (search.loading) return [0, 1, 2, 3].map((n) => <CardRowSkeleton key={n} />);
  if (!rows.length) return <Text style={s.note}>{search.text ? 'No cards match. Try just the name.' : 'A name and number works best, like “mew 205”.'}</Text>;
  return rows.map((card) => <CardRow key={card.id} card={card} variants={prices.get(card.id)} onPress={pick} right={<Count n={added(card.id)} />} />);
}

function Mine({ text, lines, onAdd }) {
  const s = useStyles(styles);
  const items = useItems();
  const rows = useMemo(() => arrange(items, { query: text }).slice(0, SHOWN), [items, text]);
  const added = (id) => lines.find((l) => l.id === `mine~${id}`)?.quantity;
  if (!rows.length) return <Text style={s.note}>{items.length ? 'No cards like that in your collection.' : 'Your collection is empty.'}</Text>;
  return rows.map((item) => <CardRow key={item.id} card={item} owned={item.quantity} onPress={(picked) => onAdd([lineFromItem(picked)])} right={<Count n={added(item.id)} />} />);
}

/** Everything that's been scanned in one tap. `used`: what the list has of it. */
function Scanned({ scanned, used, onAdd }) {
  const lines = unusedScans(scanned, used);
  if (!lines.length) return null;
  const count = cardCount(lines);
  return (
    <Button
      secondary
      icon="scan"
      label={count === 1 ? 'Add the card you just scanned' : `Add the ${count} cards you just scanned`}
      onPress={() => onAdd(lines, usedScans(scanned))}
    />
  );
}

/**
 * Stays open so cards can be added one after another. `lines` is what's been added so far, and `used` the scans in it.
 * scanned: from scannedCards().
 */
export default function AddSheet({ title, lines, scanned, used, onAdd, onClose }) {
  const { c } = useTheme();
  const { height } = useWindowDimensions();
  const [source, setSource] = useState('en');
  const [text, setText] = useState('');
  const field = useRef(null);
  const { total, cards } = stackTotal(lines);

  function clear() {
    setText('');
    field.current?.focus();
  }
  return (
    <Sheet title={title} onClose={onClose} footer={<Button label={cards ? `Done: ${plural(cards, 'card')}, ${money(total)}` : 'Done'} onPress={onClose} />}>
      <View style={{ minHeight: Math.round(height * 0.6), gap: space.md }}>
        <TextField
          ref={field}
          autoFocus
          icon="search"
          placeholder="Name, number or set"
          value={text}
          onChangeText={setText}
          selectTextOnFocus
          autoCapitalize="none"
          autoCorrect={false}
          enterKeyHint="search"
          right={text ? <IconButton icon="close-circle" label="Clear" color={c.muted} style={{ marginRight: -space.md }} onPress={clear} /> : null}
        />
        <Segmented label="Where from" options={SOURCES} value={source} onChange={setSource} />
        {text ? null : <Scanned scanned={scanned} used={lines.length ? used : undefined} onAdd={onAdd} />}
        <View>{source === 'mine' ? <Mine text={text} lines={lines} onAdd={onAdd} /> : <Found text={text} lang={source} lines={lines} onAdd={onAdd} />}</View>
      </View>
    </Sheet>
  );
}
