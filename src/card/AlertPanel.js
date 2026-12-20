import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useBilling } from '../billing';
import { alertsLeft } from '../pro';
import { alerts, useAlerts } from '../store';
import { money, space, type, useTheme } from '../theme';
import { Button, IconButton, Segmented, TextField, useStyles, useToast } from '../ui';
import { ProLock } from '../upgrade/ProLock';
import { alertHit } from '../value/alerts';
import { dayText, parseMoney } from './cardPage';

const styles = (c) => ({
  small: { ...type.small, color: c.muted },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.sm, borderTopWidth: 1, borderColor: c.line },
  title: { ...type.small, fontWeight: '600', color: c.text },
});

export const alertWords = (alert) => `${alert.direction === 'above' ? 'Above' : 'Below'} ${money(alert.target)}`;

export function alertSummary(list) {
  const reached = list.find((a) => a.firedAt);
  if (reached) return `Reached: ${alertWords(reached).toLowerCase()}`;
  if (list.length > 1) return `${list.length} alerts set`;
  return list.length ? alertWords(list[0]) : 'Know when the price moves';
}

export default function AlertPanel({ cardId, card, variant, list, labels }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const toast = useToast();
  const [direction, setDirection] = useState('above');
  const [text, setText] = useState('');
  const [error, setError] = useState(null);
  const left = alertsLeft(useAlerts().length, useBilling());

  async function add() {
    const target = parseMoney(text);
    if (!(target > 0)) {
      setError('Type a price, like 25');
      return;
    }
    if (variant.price != null && alertHit({ direction, target }, variant.price)) {
      setError(`It’s already ${direction} that, at ${money(variant.price)}`);
      return;
    }
    try {
      await alerts.add({ cardId, variant: variant.key, basis: variant.basis, name: card.name, image: card.preview, direction, target });
      setText('');
      toast('Alert set');
    } catch (err) {
      toast(err.message, { tone: 'bad' });
    }
  }
  const remove = (id) => alerts.remove(id).catch((err) => toast(err.message, { tone: 'bad' }));

  return (
    <View style={{ gap: space.md }}>
      {variant?.key && left <= 0 ? <ProLock feature="alerts" text="You’ve set your free price alert. With Pro you can set as many as you like." /> : null}
      {variant?.key && left > 0 ? (
        <>
          <Segmented
            label="Tell me when the price"
            options={[{ key: 'above', label: 'Goes above' }, { key: 'below', label: 'Drops below' }]}
            value={direction}
            onChange={(key) => {
              setDirection(key);
              setError(null);
            }}
          />
          <TextField
            label={`Price in dollars${labels ? ` for ${variant.label}` : ''}`}
            placeholder={variant.price == null ? 'Such as 25' : `Now ${money(variant.price)}`}
            inputMode="decimal"
            value={text}
            onChangeText={(t) => {
              setText(t);
              setError(null);
            }}
            onSubmitEditing={add}
            error={error}
            help="You’ll see it here in the app when prices update. We don’t send messages."
          />
          <Button secondary icon="notifications-outline" label="Set alert" onPress={add} />
        </>
      ) : null}
      {list.length ? (
        <View role="list">
          {list.map((a) => (
            <View key={a.id} role="listitem" style={s.row}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.title}>{alertWords(a)}</Text>
                <Text style={s.small}>{[labels?.[a.variant], a.firedAt ? `Reached ${a.firedPrice == null ? '' : `${money(a.firedPrice)} `}on ${dayText(a.firedAt)}` : `Set ${dayText(a.addedAt)}`].filter(Boolean).join(' · ')}</Text>
              </View>
              <IconButton icon="trash-outline" label={`Remove alert: ${alertWords(a)}`} color={c.muted} onPress={() => remove(a.id)} />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
