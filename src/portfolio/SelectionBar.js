// Picking several cards at once: the bar at the top that says how many, and the actions at the bottom.
import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { cardCount, totalValue } from '../collection';
import { useLayer } from '../nav';
import { plural } from '../portfolio';
import { money, radius, space, tabular, type, useTheme } from '../theme';
import { Icon, IconButton, Panel, Row, Sheet, useStyles } from '../ui';
import { CONDITIONS } from '../value/condition';
import { TextButton } from './CardBrowser';

export const ACTIONS_HEIGHT = 72;

const styles = (c) => ({
  top: { flexDirection: 'row', alignItems: 'center', minHeight: 56, gap: space.xs, marginLeft: -10 },
  count: { ...type.label, color: c.text },
  sum: { ...type.small, ...tabular, color: c.muted },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, height: ACTIONS_HEIGHT, flexDirection: 'row', justifyContent: 'center', gap: space.sm, padding: space.sm, borderTopWidth: 1, borderColor: c.line, backgroundColor: c.panel },
  action: { flex: 1, maxWidth: 200, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: radius.md },
  actionOn: { backgroundColor: c.soft },
  off: { opacity: 0.4 },
  label: { ...type.caption },
});

export function SelectionTop({ chosen, allChosen, onAll, onDone }) {
  const s = useStyles(styles);
  useLayer(onDone);
  const copies = cardCount(chosen);
  return (
    <View style={s.top}>
      <IconButton icon="close" label="Stop selecting" onPress={onDone} />
      <View style={{ flex: 1 }} role="status" aria-live="polite">
        <Text style={s.count}>{chosen.length ? `${chosen.length.toLocaleString('en-US')} selected` : 'Select cards'}</Text>
        {chosen.length ? (
          <Text style={s.sum}>
            {money(totalValue(chosen))} · {copies.toLocaleString('en-US')} {copies === 1 ? 'copy' : 'copies'}
          </Text>
        ) : null}
      </View>
      <TextButton label={allChosen ? 'Select none' : 'Select all'} onPress={onAll} />
    </View>
  );
}

function Action({ icon, label, danger, disabled, onPress }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const color = danger ? c.bad : c.text;
  return (
    <Pressable role="button" disabled={disabled} onPress={onPress} style={(p) => [s.action, (p.pressed || p.hovered) && s.actionOn, disabled && s.off]}>
      <Icon name={icon} size={22} color={color} />
      <Text style={[s.label, { color }]}>{label}</Text>
    </Pressable>
  );
}

export function SelectionActions({ chosen, onStack, onCondition, onRemove }) {
  const s = useStyles(styles);
  const [asking, setAsking] = useState(false);
  const none = !chosen.length;
  return (
    <>
      <View style={s.bottom} role="toolbar" aria-label="Selected cards">
        <Action icon="storefront-outline" label="Add to stack" disabled={none} onPress={onStack} />
        <Action icon="sparkles-outline" label="Condition" disabled={none} onPress={() => setAsking(true)} />
        <Action icon="trash-outline" label="Remove" danger disabled={none} onPress={onRemove} />
      </View>
      {asking ? (
        <Sheet title={`Condition of ${plural(chosen.length, 'card')}`} onClose={() => setAsking(false)}>
          <Panel flush>
            {CONDITIONS.map((condition) => (
              <Row
                key={condition.key}
                title={condition.label}
                sub={condition.hint}
                onPress={() => {
                  setAsking(false);
                  onCondition(condition);
                }}
              />
            ))}
          </Panel>
        </Sheet>
      ) : null}
    </>
  );
}
