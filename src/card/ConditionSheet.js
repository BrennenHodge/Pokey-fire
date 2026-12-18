import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { radius, space, tabular, type, useTheme, worthText } from '../theme';
import { Icon, Sheet, useStyles } from '../ui';
import { CONDITIONS, priceOf } from '../value/condition';

const styles = (c) => ({
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.md },
  on: { backgroundColor: c.soft },
  name: { ...type.body, lineHeight: 22, fontWeight: '500', color: c.text },
  strong: { fontWeight: '700' },
  small: { ...type.small, color: c.muted },
  price: { ...type.small, ...tabular, color: c.muted },
});

/** Pick a condition, seeing what each does to the price (`marketPrice`, for a Near Mint copy). */
export function ConditionSheet({ value, marketPrice, onPick, onClose }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  return (
    <Sheet title="What condition is it in?" onClose={onClose}>
      <View role="radiogroup" aria-label="Condition" style={{ marginHorizontal: -space.md }}>
        {CONDITIONS.map((k) => {
          const on = k.key === value;
          const { price } = priceOf({ marketPrice, condition: k.key });
          return (
            <Pressable
              key={k.key}
              role="radio"
              aria-checked={on}
              onPress={() => {
                onPick(k.key);
                onClose();
              }}
              style={(p) => [s.row, (on || p.pressed || p.hovered) && s.on]}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[s.name, on && s.strong]}>{k.label}</Text>
                <Text style={s.small}>{k.hint}</Text>
              </View>
              {price == null ? null : <Text style={[s.price, on && { color: c.text, fontWeight: '700' }]}>{worthText(price, k.estimate)}</Text>}
              <View style={{ width: 20 }}>{on ? <Icon name="checkmark" size={20} /> : null}</View>
            </Pressable>
          );
        })}
      </View>
      {marketPrice == null ? null : <Text style={s.small}>Prices for worn cards are estimates.</Text>}
    </Sheet>
  );
}
