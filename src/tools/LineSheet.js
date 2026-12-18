// Changing one card in a stack: how many, which printing, at what price.
import React, { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { Stepper } from '../card/Stepper';
import VariantPicker from '../card/VariantPicker';
import { usePrices } from '../livePrices';
import { space, type } from '../theme';
import { Button, CardImage, Sheet, TextField, useStyles } from '../ui';
import { changePrinting, editLine, parseAmount } from './showState';

const styles = (c) => ({
  head: { flexDirection: 'row', gap: space.lg, alignItems: 'center' },
  muted: { ...type.small, color: c.muted },
  label: { ...type.small, fontWeight: '600', color: c.text },
});

/** `onChange(change)` gets a function from the old list to the new one; `onMoved(id)` the line's new id. */
export default function LineSheet({ line, onChange, onMoved, onRemove, onClose }) {
  const s = useStyles(styles);
  // The owner's own cards keep their own price; any other has printings to choose from.
  const choosable = Boolean(line.variant || line.choice);
  const ids = useMemo(() => (choosable ? [line.cardId] : []), [choosable, line.cardId]);
  const variants = usePrices(ids).get(line.cardId);
  const [price, setPrice] = useState(line.price == null ? '' : String(line.price));
  const typed = price.trim() ? parseAmount(price) : null;
  const bad = Boolean(price.trim()) && typed == null;

  function keepPrice() {
    if (!bad && typed !== line.price) onChange((list) => editLine(list, line.id, { price: typed, estimate: false, typed: true, choice: false }));
  }
  function choose(key) {
    const variant = variants.find((v) => v.key === key);
    onChange((list) => changePrinting(list, line.id, variant));
    setPrice(variant.price == null ? '' : String(variant.price));
    onMoved(`${line.cardId}~${key}`);
  }
  function done() {
    keepPrice();
    if (!bad) onClose();
  }

  return (
    <Sheet
      title={line.name}
      onClose={() => {
        keepPrice();
        onClose();
      }}
      footer={
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button secondary danger icon="trash-outline" label="Remove" onPress={onRemove} style={{ flex: 1 }} />
          <Button label="Done" onPress={done} style={{ flex: 1 }} />
        </View>
      }
    >
      <View style={s.head}>
        <CardImage uri={line.image} width={88} name={line.name} />
        <View style={{ flex: 1, minWidth: 0, gap: space.md, alignItems: 'flex-start' }}>
          <Text style={s.muted}>{line.detail}</Text>
          <Stepper value={line.quantity} max={999} onChange={(quantity) => onChange((list) => editLine(list, line.id, { quantity }))} />
        </View>
      </View>
      {variants?.length > 1 ? (
        <View style={{ gap: space.sm }}>
          <Text style={s.label}>Printing</Text>
          <VariantPicker variants={variants} value={line.variant} onChange={choose} />
        </View>
      ) : null}
      <TextField
        label="Price of one, in dollars"
        inputMode="decimal"
        placeholder="No price"
        value={price}
        onChangeText={setPrice}
        onSubmitEditing={done}
        selectTextOnFocus
        error={bad ? 'Type an amount, like 12.50' : null}
      />
    </Sheet>
  );
}
