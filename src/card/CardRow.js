import React, { memo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { listPrice } from '../livePrices';
import { money, radius, space, tabular, type } from '../theme';
import { CardImage, PriceText, Skeleton, useStyles } from '../ui';

/** Every row is this tall, so a long list knows where everything is. */
export const ROW_HEIGHT = 84;

const styles = (c) => ({
  row: { height: ROW_HEIGHT, flexDirection: 'row', alignItems: 'center' },
  main: { flex: 1, minWidth: 0, height: '100%', flexDirection: 'row', alignItems: 'center', gap: space.md, borderRadius: radius.md },
  pressed: { backgroundColor: c.soft },
  text: { flex: 1, minWidth: 0, gap: 2 },
  name: { ...type.label, color: c.text, textWrap: 'balance' },
  where: { flexDirection: 'row', gap: 4 },
  muted: { ...type.small, lineHeight: 18, color: c.muted },
  number: { flexShrink: 0 },
  end: { alignItems: 'flex-end', gap: 2 },
  price: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  small: { ...type.caption, ...tabular, fontWeight: '500', color: c.muted },
});

function spoken({ name, setName, number }, price, owned) {
  const worth = price?.value == null ? null : `${price.from ? 'from ' : price.estimate ? 'about ' : ''}${money(price.value)}`;
  return [name, [setName, number && `number ${number}`].filter(Boolean).join(' '), worth, owned > 0 && `you have ${owned}`].filter(Boolean).join(', ');
}

/**
 * One card in a list. `card` is a Brief, a Card or a saved Item; `variants` are its printings once
 * looked up (null = none); `owned` is how many copies the owner has; `right` is a button at the end.
 */
export const CardRow = memo(function CardRow({ card, variants, owned = 0, onPress, right, style }) {
  const s = useStyles(styles);
  const price = listPrice(card, variants);
  const setName = card.set?.name ?? card.setName;
  const { number } = card;
  const body = (
    <>
      <CardImage uri={card.imageSmall ?? card.image} width={48} name={card.name} />
      <View style={s.text}>
        <Text numberOfLines={2} style={s.name}>
          {card.name}
        </Text>
        <View style={s.where}>
          {setName ? (
            <Text numberOfLines={1} style={[s.muted, { flexShrink: 1 }]}>
              {setName}
            </Text>
          ) : null}
          {number ? <Text numberOfLines={1} style={[s.muted, s.number]}>{`${setName ? '· ' : ''}#${number}`}</Text> : null}
        </View>
      </View>
      <View style={s.end}>
        {price ? (
          <View style={s.price}>
            {price.from ? <Text style={s.small}>from</Text> : null}
            <PriceText value={price.value} estimate={price.estimate} size={15} style={price.value == null && s.small} />
          </View>
        ) : null}
        {owned > 0 ? <Text style={s.small}>{`${owned} owned`}</Text> : null}
      </View>
    </>
  );
  return (
    <View style={[s.row, style]}>
      {onPress ? (
        <Pressable role="button" aria-label={spoken({ name: card.name, setName, number }, price, owned)} onPress={() => onPress(card)} style={(p) => [s.main, p.pressed && s.pressed]}>
          {body}
        </Pressable>
      ) : (
        <View style={s.main}>{body}</View>
      )}
      {right}
    </View>
  );
});

/** A row still on its way. */
export function CardRowSkeleton() {
  const s = useStyles(styles);
  return (
    <View style={[s.row, { gap: space.md }]}>
      <Skeleton width={48} height={67} radius={3} />
      <View style={[s.text, { gap: space.sm }]}>
        <Skeleton width="60%" height={14} />
        <Skeleton width="40%" height={12} />
      </View>
    </View>
  );
}

export default CardRow;
