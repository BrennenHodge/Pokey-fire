import React, { useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { cardCount } from '../collection';
import { plural } from '../portfolio';
import { collection, useRemoved } from '../store';
import { relativeDate, space, type } from '../theme';
import { Button, CardImage, EmptyState, FullScreen, useStyles, useToast } from '../ui';

const styles = (c) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, paddingHorizontal: space.lg },
  line: { borderTopWidth: 1, borderColor: c.line },
  name: { ...type.body, fontWeight: '600', color: c.text },
  muted: { ...type.small, color: c.muted },
});

export default function RemovedOverlay({ onClose }) {
  const toast = useToast();
  const removed = useRemoved();
  const [busy, setBusy] = useState(null); // an item's id, or 'all'

  async function restore(key, items) {
    setBusy(key);
    let done = 0;
    try {
      for (const item of items) {
        await collection.restoreRemoved(item.id);
        done += item.quantity;
      }
      toast(items.length === 1 ? `${items[0].name} is back` : `${plural(done, 'card')} are back`);
    } catch (e) {
      toast(e.message, { tone: 'bad' });
    } finally {
      setBusy(null);
    }
  }

  if (!removed.length) {
    return (
      <FullScreen title="Recently removed" onClose={onClose}>
        <EmptyState icon="time-outline" title="Nothing here" text="Removed cards stay here for 30 days." />
      </FullScreen>
    );
  }

  const cards = cardCount(removed);
  return (
    <FullScreen
      title="Recently removed"
      onClose={onClose}
      scroll={false}
      footer={removed.length > 1 ? <Button secondary label={`Restore all ${plural(cards, 'card')}`} loading={busy === 'all'} disabled={Boolean(busy)} onPress={() => restore('all', removed)} /> : null}
    >
      <FlatList
        data={removed}
        extraData={busy}
        keyExtractor={(item) => item.id}
        initialNumToRender={12}
        ListHeaderComponent={<Intro />}
        renderItem={({ item, index }) => <Removed item={item} first={index === 0} loading={busy === item.id} disabled={Boolean(busy)} onRestore={() => restore(item.id, [item])} />}
      />
    </FullScreen>
  );
}

function Intro() {
  const s = useStyles(styles);
  return <Text style={[s.muted, { paddingHorizontal: space.lg, paddingBottom: space.sm }]}>Removed cards stay here for 30 days.</Text>;
}

function Removed({ item, first, loading, disabled, onRestore }) {
  const s = useStyles(styles);
  const where = [item.setName, item.number && `#${item.number}`].filter(Boolean).join(' · ');
  const when = [`Removed ${relativeDate(item.removedAt)}`, item.quantity > 1 && `${item.quantity.toLocaleString('en-US')} copies`].filter(Boolean).join(' · ');
  return (
    <View style={[s.row, !first && s.line]}>
      <CardImage uri={item.image} width={48} name={item.name} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.name} numberOfLines={2}>
          {item.name}
        </Text>
        {where ? (
          <Text style={s.muted} numberOfLines={1}>
            {where}
          </Text>
        ) : null}
        <Text style={s.muted}>{when}</Text>
      </View>
      <Button secondary label="Restore" loading={loading} disabled={disabled} onPress={onRestore} />
    </View>
  );
}
