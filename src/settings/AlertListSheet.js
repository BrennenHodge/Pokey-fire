// Every price alert that's set, so that one can be found and removed without remembering its card.
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { alertWords } from '../card/AlertPanel';
import { useNav } from '../nav';
import { alerts, useAlerts } from '../store';
import { radius, space, type } from '../theme';
import { CardImage, IconButton, Sheet, useStyles, useToast } from '../ui';

const styles = (c) => ({
  row: { flexDirection: 'row', alignItems: 'center' },
  main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 72, paddingVertical: space.sm, borderRadius: radius.sm },
  pressed: { backgroundColor: c.soft },
  name: { ...type.label, color: c.text },
  muted: { ...type.small, color: c.muted },
});

export default function AlertListSheet({ onClose }) {
  const s = useStyles(styles);
  const toast = useToast();
  const { open } = useNav();
  const list = useAlerts();

  function show(alert) {
    onClose();
    open('card', { cardId: alert.cardId });
  }
  async function remove(alert) {
    try {
      await alerts.remove(alert.id);
      toast('Alert removed');
    } catch (e) {
      toast(e.message, { tone: 'bad' });
    }
  }

  return (
    <Sheet title="Price alerts" onClose={onClose}>
      {list.length ? (
        <View>
          {list.map((a) => (
            <View key={a.id} style={s.row}>
              <Pressable role="button" onPress={() => show(a)} style={(p) => [s.main, (p.pressed || p.hovered) && s.pressed]}>
                <CardImage uri={a.image} width={40} name={a.name} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.name} numberOfLines={1}>
                    {a.name}
                  </Text>
                  <Text style={s.muted}>{`${alertWords(a)}${a.firedAt ? ', reached' : ''}`}</Text>
                </View>
              </Pressable>
              <IconButton icon="trash-outline" label={`Remove the alert for ${a.name}`} onPress={() => remove(a)} />
            </View>
          ))}
        </View>
      ) : (
        <Text style={s.muted}>None yet. To set one, open a card and choose Price alert.</Text>
      )}
    </Sheet>
  );
}
