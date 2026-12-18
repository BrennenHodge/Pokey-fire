// The rows on the card-show page.
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { money, space, tabular, type, useTheme } from '../theme';
import { CardImage, Icon, useStyles } from '../ui';

export const LINE_HEIGHT = 72;

const styles = (c) => ({
  row: { minHeight: LINE_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  short: { minHeight: 52 },
  pressed: { backgroundColor: c.soft },
  name: { ...type.label, color: c.text },
  muted: { ...type.small, ...tabular, lineHeight: 18, color: c.muted },
  value: { ...type.label, fontSize: 17, ...tabular, color: c.text },
  about: { fontWeight: '500', color: c.muted },
});

/** A card in a stack. */
export function Line({ line, onPress }) {
  const s = useStyles(styles);
  const { price, quantity } = line;
  return (
    <Pressable role="button" onPress={onPress} style={(p) => [s.row, (p.pressed || p.hovered) && s.pressed]}>
      <CardImage uri={line.image} width={40} name={line.name} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.name} numberOfLines={1}>
          {line.name}
        </Text>
        <Text style={s.muted} numberOfLines={1}>
          {line.choice ? `Pick version · ${line.detail}` : line.detail}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        {price == null ? (
          <Text style={s.muted}>No price</Text>
        ) : (
          <Text style={s.value}>
            {line.estimate ? <Text style={s.about}>About </Text> : null}
            {money(price * quantity)}
          </Text>
        )}
        {quantity > 1 ? <Text style={s.muted}>{price == null ? `${quantity} copies` : `${quantity} × ${money(price)}`}</Text> : null}
      </View>
    </Pressable>
  );
}

/** Something else that counts towards a side of a trade. */
export function SideLine({ icon, label, value, onPress }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  return (
    <Pressable role="button" onPress={onPress} style={(p) => [s.row, s.short, (p.pressed || p.hovered) && s.pressed]}>
      <View style={{ width: 40, alignItems: 'center' }}>
        <Icon name={icon} size={22} color={c.muted} />
      </View>
      <Text style={[s.name, { flex: 1 }]}>{label}</Text>
      <Text style={s.value}>{value}</Text>
    </Pressable>
  );
}
