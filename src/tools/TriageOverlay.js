// "Sort my cards": what to do with every card in the collection.
import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { cardCount, itemValue } from '../collection';
import { useLayer, useNav } from '../nav';
import { plural } from '../portfolio';
import CardList from '../portfolio/CardList';
import { isOwnValue, priceLabel, stateLabel } from '../portfolio/worth';
import { useItems } from '../store';
import { money, space, tabular, type, useTheme } from '../theme';
import { Button, CardImage, EmptyState, FullScreen, Icon, Panel, saveFile, useStyles, useToast } from '../ui';
import { triage } from '../value/insights';
import { GROUPS, listCsv, listText } from './lists';

const ROW = 108;

const styles = (c) => ({
  intro: { ...type.small, color: c.muted },
  group: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  pressed: { backgroundColor: c.soft },
  groupName: { ...type.heading, color: c.text },
  muted: { ...type.small, color: c.muted },
  right: { alignItems: 'flex-end' },
  value: { ...type.label, ...tabular, color: c.text },
  head: { paddingHorizontal: space.lg, paddingBottom: space.md, gap: 2 },
  total: { ...type.title, ...tabular, color: c.text },
  row: { flex: 1, minWidth: 0, flexDirection: 'row', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.sm },
  line: { flexDirection: 'row', gap: space.sm },
  name: { ...type.label, color: c.text, flex: 1 },
  small: { fontSize: 13, lineHeight: 18, color: c.muted },
  reason: { fontSize: 13, lineHeight: 18, color: c.text, marginTop: 2 },
});

function Group({ group, onPress }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  return (
    <Pressable role="button" onPress={onPress} style={(p) => [s.group, (p.pressed || p.hovered) && s.pressed]}>
      <Icon name={group.icon} size={24} color={c.muted} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.groupName}>{group.label}</Text>
        <Text style={s.muted}>{group.hint}</Text>
      </View>
      <View style={s.right}>
        <Text style={s.value}>{money(group.value)}</Text>
        <Text style={s.muted}>{plural(group.cards, 'card')}</Text>
      </View>
      <Icon name="chevron-forward" size={18} color={c.muted} />
    </Pressable>
  );
}

function details(item) {
  const where = [item.setName, item.number && `#${item.number}`].filter(Boolean).join(' ');
  return [item.quantity > 1 && `${item.quantity} copies`, where, stateLabel(item), isOwnValue(item) && 'your value'].filter(Boolean).join(' · ');
}

function Suggestion({ item, reason, onPress }) {
  const s = useStyles(styles);
  return (
    <Pressable role="button" onPress={() => onPress(item)} style={(p) => [s.row, (p.pressed || p.hovered) && s.pressed]}>
      <CardImage uri={item.image} width={64} name={item.name} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={s.line}>
          <Text style={s.name} numberOfLines={1}>
            {item.name}
          </Text>
          <Text style={s.value}>{priceLabel(item, itemValue(item))}</Text>
        </View>
        <Text style={s.small} numberOfLines={1}>
          {details(item)}
        </Text>
        <Text style={s.reason} numberOfLines={3}>
          {reason}
        </Text>
      </View>
    </Pressable>
  );
}

function GroupPage({ group, onBack }) {
  const s = useStyles(styles);
  const toast = useToast();
  const { open } = useNav();
  useLayer(onBack);
  const rows = useMemo(() => group.items.map((entry) => ({ ...entry, id: entry.item.id })), [group]);
  const openCard = useCallback((item) => open('card', { itemId: item.id }), [open]);
  const renderItem = useCallback(({ id, item, reason }) => <Suggestion key={id} item={item} reason={reason} onPress={openCard} />, [openCard]);

  const run = (task, done, failed) => async () => {
    try {
      await task();
      if (done) toast(done);
    } catch {
      toast(failed, { tone: 'bad' });
    }
  };
  return (
    <FullScreen
      title={group.label}
      onClose={onBack}
      scroll={false}
      footer={
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button secondary icon="copy-outline" label="Copy list" style={{ flex: 1 }} onPress={run(() => Clipboard.setStringAsync(listText(group)), 'List copied', 'The list couldn’t be copied.')} />
          <Button secondary icon="download-outline" label="Save CSV" style={{ flex: 1 }} onPress={run(() => saveFile(`${group.key}-cards.csv`, listCsv(group), 'text/csv'), null, 'The file couldn’t be saved.')} />
        </View>
      }
    >
      <CardList
        items={rows}
        rowHeight={ROW}
        renderItem={renderItem}
        header={
          <View style={s.head}>
            <Text style={s.total}>{money(group.value)}</Text>
            <Text style={s.muted}>
              {plural(group.cards, 'card')} · {group.hint.toLowerCase()}
            </Text>
          </View>
        }
      />
    </FullScreen>
  );
}

export default function TriageOverlay({ onClose }) {
  const s = useStyles(styles);
  const items = useItems();
  const { setTab } = useNav();
  const groups = useMemo(() => {
    const sorted = triage(items);
    return GROUPS.map((g) => ({ ...g, ...sorted[g.key] })).filter((g) => g.items.length);
  }, [items]);
  const [openKey, setOpenKey] = useState(null);
  const group = groups.find((g) => g.key === openKey);

  if (!items.length) {
    return (
      <FullScreen title="Sort my cards" onClose={onClose}>
        <EmptyState
          icon="file-tray-full-outline"
          title="No cards to sort yet"
          text="Scan your cards, then come back to see which to sell, grade or keep."
          action={<Button icon="scan" label="Scan cards" onPress={() => setTab('scan')} />}
        />
      </FullScreen>
    );
  }
  return (
    <View style={{ flex: 1 }}>
      <FullScreen title="Sort my cards" onClose={onClose}>
        <Text style={s.intro}>What to do with your {plural(cardCount(items), 'card')}, going by their prices now.</Text>
        <Panel flush>
          {groups.map((g) => (
            <Group key={g.key} group={g} onPress={() => setOpenKey(g.key)} />
          ))}
        </Panel>
      </FullScreen>
      {group ? <GroupPage group={group} onBack={() => setOpenKey(null)} /> : null}
    </View>
  );
}
