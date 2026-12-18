// The owner's copies of a card: what condition they're in, what was paid, what they count for.
import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { cardCount, itemValue, totalValue } from '../collection';
import { money, space, tabular, type, useTheme, worthText } from '../theme';
import { Panel, Row, Segmented, useStyles } from '../ui';
import { CONDITIONS, conditionOf } from '../value/condition';
import { changeText, dayText, gainOn, gradeText } from './cardPage';
import { GradeSheet, MoneySheet, NoteSheet } from './copySheets';

const styles = (c) => ({
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.sm },
  heading: { ...type.heading, color: c.text },
  small: { ...type.small, ...tabular, color: c.muted },
  copy: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: 10 },
  on: { backgroundColor: c.soft },
  copyTitle: { ...type.small, fontWeight: '500', color: c.text },
  strong: { fontWeight: '700' },
  value: { ...type.small, ...tabular, color: c.text, textAlign: 'right' },
  block: { padding: space.lg, gap: space.sm },
});

function Heading({ title, right }) {
  const s = useStyles(styles);
  return (
    <View style={s.head}>
      <Text role="heading" aria-level={3} style={s.heading}>
        {title}
      </Text>
      <Text style={s.small}>{right}</Text>
    </View>
  );
}

/** Every copy of a card, for when there's more than one kind. */
export function CopyList({ copies, current, onPick }) {
  const s = useStyles(styles);
  return (
    <View style={{ gap: space.sm }}>
      <Heading title={`You own ${cardCount(copies).toLocaleString('en-US')}`} right={money(totalValue(copies))} />
      <Panel flush>
        {copies.map((item) => {
          const on = item.id === current?.id;
          return (
            <Pressable key={item.id} role="button" aria-pressed={on} onPress={() => onPick(item)} style={(p) => [s.copy, (on || p.pressed || p.hovered) && s.on]}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[s.copyTitle, on && s.strong]}>{item.variantLabel || 'Printing not known'}</Text>
                <Text style={s.small}>{gradeText(item.grade) ?? conditionOf(item.condition).label}</Text>
              </View>
              <View>
                <Text style={[s.value, s.strong]}>{worthText(item.price == null ? null : itemValue(item), item.priceEstimate)}</Text>
                {item.quantity > 1 ? <Text style={[s.small, { textAlign: 'right' }]}>{`${item.quantity} copies`}</Text> : null}
              </View>
            </Pressable>
          );
        })}
      </Panel>
    </View>
  );
}

/** Everything about one saved copy. `title` tells it from the others, when there are some; `onSave(patch)` resolves to whether it was saved. */
export default function CopyPanel({ item, title, card, variant, affiliate, onSave, onAddAnother, onWrongCard, onRemove }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const [sheet, setSheet] = useState(null);
  const condition = conditionOf(item.condition);
  const gain = gainOn(item);
  const each = item.quantity > 1 ? ' each' : '';
  const sheetProps = { onSave, onClose: () => setSheet(null) };
  const worn = condition.estimate && item.price != null && item.manualPrice == null;
  return (
    <View style={{ gap: space.sm }}>
      <Heading title={title ?? (item.quantity > 1 ? `Your ${item.quantity.toLocaleString('en-US')} copies` : 'Your copy')} right={item.addedAt ? `Added ${dayText(item.addedAt)}` : ''} />
      <Panel flush>
        {item.grade ? null : (
          <View style={s.block}>
            <Segmented label="Condition" options={CONDITIONS.map((k) => ({ key: k.key, label: k.key }))} value={item.condition} onChange={(key) => key !== item.condition && onSave({ condition: key })} />
            <Text style={s.small} aria-live="polite">
              <Text style={{ color: c.text, fontWeight: '600' }}>{condition.label}. </Text>
              {`${condition.hint}.${worn ? ` About ${money(item.price)}${each}, an estimate.` : ''}`}
            </Text>
          </View>
        )}
        <Row title="Grade" right={gradeText(item.grade) ?? 'Not graded'} sub={item.grade && item.gradedPrice == null && item.manualPrice == null ? 'Counted at the ungraded price' : null} onPress={() => setSheet('grade')} />
        <Row title="What you paid" right={item.paid == null ? 'Add' : `${money(item.paid)}${each}`} sub={gain ? <Gain gain={gain} quantity={item.quantity} /> : null} onPress={() => setSheet('paid')} />
        <Row title="Your own value" right={item.manualPrice == null ? 'Add' : `${money(item.manualPrice)}${each}`} sub={item.manualPrice == null ? null : 'Counts instead of the market price'} onPress={() => setSheet('value')} />
        <Row title="Note" right={item.note ? 'Edit' : 'Add'} sub={item.note || null} onPress={() => setSheet('note')} />
        {onAddAnother ? <Row icon="add" title="Add another copy" onPress={onAddAnother} /> : null}
        <Row icon="swap-horizontal" title={item.cardId ? 'Not this card?' : 'Find this card'} onPress={onWrongCard} />
        <Row icon="trash-outline" title="Remove from collection" danger onPress={onRemove} right={<View />} />
      </Panel>

      {sheet === 'grade' ? <GradeSheet card={card} variant={variant} item={item} affiliate={affiliate} {...sheetProps} /> : null}
      {sheet === 'paid' ? <MoneySheet title="What you paid" label="Price of one copy, in dollars" field="paid" value={item.paid} {...sheetProps} /> : null}
      {sheet === 'value' ? <MoneySheet title="Your own value" label="What one copy is worth, in dollars" help="Counts instead of the market price until you clear it." field="manualPrice" value={item.manualPrice} {...sheetProps} /> : null}
      {sheet === 'note' ? <NoteSheet value={item.note} {...sheetProps} /> : null}
    </View>
  );
}

function Gain({ gain, quantity }) {
  const { c } = useTheme();
  const up = gain.amount > 0;
  return <Text style={{ color: up ? c.good : c.bad, fontWeight: '600' }}>{`${up ? 'Up' : 'Down'} ${changeText({ ...gain, amount: gain.amount * quantity })}`}</Text>;
}
