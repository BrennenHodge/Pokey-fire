import React from 'react';
import { Text, View } from 'react-native';
import { findVariant } from '../../shared/variants.js';
import { priceLine, sourceText } from '../card/cardPage';
import { Stepper } from '../card/Stepper';
import VariantPicker from '../card/VariantPicker';
import { space, tabular, type, useTheme } from '../theme';
import { Button, Panel, PriceText, Row, Sheet } from '../ui';
import { EntryPicture } from './Tray';

/** One card from the tray that was added or looked up, to put right. entry: from trayOf(). */
export default function EntrySheet({ entry, onClose, onVariant, onCopies, onAdd, onWrong, onCard, onRemove }) {
  const { c } = useTheme();
  const { card, item, name, price } = entry;
  const variants = card.prices?.variants ?? [];
  const variant = findVariant(variants, item?.variant ?? entry.variant);
  const { setName = card.set?.name, number } = item ?? card;
  const place = [setName, number && `#${number}`].filter(Boolean).join(' · ');
  return (
    <Sheet title={name} onClose={onClose} footer={item ? null : <Button label="Add to collection" onPress={onAdd} />}>
      <View style={{ flexDirection: 'row', gap: space.lg }}>
        <EntryPicture entry={entry} width={104} />
        <View style={{ flex: 1, minWidth: 0, gap: space.xs, justifyContent: 'center' }}>
          <Text style={{ ...type.small, color: c.muted }}>{place}</Text>
          <PriceText value={price} estimate={entry.estimate} size={26} />
          {variant?.price == null ? null : <Text style={{ ...type.small, ...tabular, color: c.muted }}>{variant.price === price ? sourceText(variant) : priceLine(variant)}</Text>}
        </View>
      </View>
      {variants.length > 1 ? <VariantPicker variants={variants} value={variant?.key} suggested={card.suggestedVariant} onChange={onVariant} /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <View style={{ flex: 1 }}>
          <Text style={{ ...type.body, fontWeight: '500', color: c.text }}>Copies scanned</Text>
          {item?.quantity > entry.copies ? <Text style={{ ...type.small, color: c.muted }}>{`${item.quantity} in your collection`}</Text> : null}
        </View>
        <Stepper value={entry.copies} max={99} onChange={onCopies} onRemove={onRemove} />
      </View>
      <Panel flush>
        <Row icon="swap-horizontal-outline" title="Not this card" onPress={onWrong} />
        <Row icon="document-text-outline" title="Open card page" onPress={onCard} />
        <Row icon="trash-outline" title="Remove" danger right={<View />} onPress={onRemove} />
      </Panel>
    </Sheet>
  );
}
