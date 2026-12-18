// Price alerts that have gone off and haven't been looked at.
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { alerts } from '../store';
import { money, relativeDate, space, type } from '../theme';
import { Button, CardImage, Sheet, useStyles, useToast } from '../ui';

const styles = (c) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 72, paddingVertical: space.sm, marginHorizontal: -space.sm, paddingHorizontal: space.sm, borderRadius: 10 },
  pressed: { backgroundColor: c.soft },
  name: { ...type.label, color: c.text },
  muted: { ...type.small, color: c.muted },
});

export const firedAlerts = (list) => list.filter((a) => a.firedAt && !a.seenAt);

export default function AlertsSheet({ fired, onOpen, onClose }) {
  const s = useStyles(styles);
  const toast = useToast();
  const seen = (list) => Promise.all(list.map((a) => alerts.markSeen(a.id))).catch((e) => toast(e.message, { tone: 'bad' }));

  function dismiss() {
    onClose();
    seen(fired);
  }

  return (
    <Sheet title="Price alerts" onClose={onClose} footer={<Button secondary label="Mark all as seen" onPress={dismiss} />}>
      <View>
        {fired.map((a) => (
          <Pressable
            key={a.id}
            role="button"
            onPress={() => {
              seen([a]);
              onOpen(a);
            }}
            style={(p) => [s.row, (p.pressed || p.hovered) && s.pressed]}
          >
            <CardImage uri={a.image} width={40} name={a.name} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.name} numberOfLines={1}>
                {a.name}
              </Text>
              <Text style={s.muted}>
                {a.direction === 'above' ? 'Rose' : 'Fell'} to {money(a.firedPrice)} {relativeDate(a.firedAt)}. Your alert: {money(a.target)}.
              </Text>
            </View>
          </Pressable>
        ))}
      </View>
    </Sheet>
  );
}
