import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { radius, space, type, useTheme } from '../theme';
import { Button, Icon, Sheet, useStyles } from '../ui';
import { conditionOf } from '../value/condition';
import { ConditionSheet } from './ConditionSheet';
import { Stepper } from './Stepper';

const styles = (c) => ({
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  condition: { height: 48, flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: c.line, backgroundColor: c.panel },
  pressed: { backgroundColor: c.soft },
  label: { ...type.label, color: c.text },
});

/** How many, what condition, Add. `onAdd({ quantity, condition })` resolves to whether it was added. */
export function AddBar({ marketPrice, onAdd }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const [quantity, setQuantity] = useState(1);
  const [condition, setCondition] = useState('NM');
  const [choosing, setChoosing] = useState(false);
  const [adding, setAdding] = useState(false);
  async function add() {
    setAdding(true);
    const added = await onAdd({ quantity, condition });
    setAdding(false);
    if (added) setQuantity(1);
  }
  return (
    <View style={s.bar}>
      <Stepper value={quantity} onChange={setQuantity} />
      <Pressable role="button" aria-label={`Condition: ${conditionOf(condition).label}`} onPress={() => setChoosing(true)} style={(p) => [s.condition, (p.pressed || p.hovered) && s.pressed]}>
        <Text style={s.label}>{condition}</Text>
        <Icon name="chevron-down" size={16} color={c.muted} />
      </Pressable>
      <Button label={quantity > 1 ? `Add ${quantity}` : 'Add'} loading={adding} onPress={add} style={{ flex: 1, paddingHorizontal: space.md }} />
      {choosing ? <ConditionSheet value={condition} marketPrice={marketPrice} onPick={setCondition} onClose={() => setChoosing(false)} /> : null}
    </View>
  );
}

/** The same, in a sheet, for another copy of a card already owned. */
export function AddSheet({ label, marketPrice, onAdd, onClose }) {
  const { c } = useTheme();
  return (
    <Sheet title="Add another copy" onClose={onClose}>
      {label ? <Text style={{ ...type.body, color: c.muted, marginTop: -space.sm }}>{label}</Text> : null}
      <AddBar
        marketPrice={marketPrice}
        onAdd={async (options) => {
          const added = await onAdd(options);
          if (added) onClose();
          return added;
        }}
      />
    </Sheet>
  );
}
