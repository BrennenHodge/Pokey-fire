// One saved card, as a picture in a grid or a row in a list.
import React, { memo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { itemValue } from '../collection';
import { money, radius, space, tabular, type, useTheme } from '../theme';
import { CardImage, Icon, useStyles } from '../ui';
import { changeOf } from './arrange';
import { gridNote, isOwnValue, priceLabel, signedMoney, stateLabel } from './worth';

const TEXT_HEIGHT = 62;
const ROW_GAP = 14;
export const LIST_ROW = 80;
export const gridRow = (width) => Math.round(width * (88 / 63)) + TEXT_HEIGHT + ROW_GAP;

const styles = (c) => ({
  picture: { position: 'relative' },
  texts: { paddingTop: 7, gap: 1 },
  name: { fontSize: 13, lineHeight: 17, fontWeight: '500', color: c.text },
  note: { fontSize: 12, lineHeight: 16, color: c.muted },
  price: { fontSize: 14, lineHeight: 19, fontWeight: '700', color: c.text, ...tabular },
  about: { fontWeight: '500', color: c.muted },
  badges: { position: 'absolute', left: 4, right: 4, bottom: 4, flexDirection: 'row', justifyContent: 'space-between' },
  badge: { minHeight: 20, paddingHorizontal: 6, borderRadius: 6, justifyContent: 'center', backgroundColor: 'rgba(12,14,18,0.82)' },
  badgeText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: '#ffffff', ...tabular },
  look: { position: 'absolute', top: 4, left: 4 },
  tick: { position: 'absolute', top: 4, right: 4, width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: c.panel },
  chosen: { position: 'absolute', top: -5, left: -5, right: -5, bottom: 4, borderRadius: radius.md, backgroundColor: c.soft },
  row: { flex: 1, height: LIST_ROW, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg },
  rowOn: { backgroundColor: c.soft },
  rowName: { ...type.label, color: c.text },
  rowSub: { fontSize: 13, lineHeight: 18, color: c.muted },
  rowRight: { alignItems: 'flex-end' },
  rowPrice: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: c.text, ...tabular },
  rowSmall: { fontSize: 13, lineHeight: 18, color: c.muted, ...tabular },
});

/** A price with its "About" in a lighter weight. */
function Price({ item, style, light }) {
  const label = priceLabel(item, itemValue(item));
  const about = label.startsWith('About ');
  return (
    <Text style={[style, item.price == null && light]} numberOfLines={1}>
      {about ? <Text style={light}>About </Text> : null}
      {about ? label.slice(6) : label}
    </Text>
  );
}

/** What a screen reader says for a card. */
function spoken(item) {
  return [
    item.name,
    item.setName,
    item.number && `number ${item.number}`,
    item.variantLabel,
    stateLabel(item),
    item.quantity > 1 && `${item.quantity} copies`,
    priceLabel(item, itemValue(item)),
    isOwnValue(item) && 'your value',
    item.needsCheck && 'needs a look',
  ]
    .filter(Boolean)
    .join(', ');
}

// Holding a card must select it, not open the browser's menu for its picture.
const held = { userSelect: 'none', WebkitTouchCallout: 'none' };
const noMenu = { onContextMenu: (e) => e.preventDefault() };

const press = ({ item, selecting, selected, onPress, onLongPress }) => ({
  role: selecting ? 'checkbox' : 'button',
  'aria-checked': selecting ? Boolean(selected) : undefined,
  'aria-label': spoken(item),
  onPress: () => onPress(item),
  onLongPress: onLongPress ? () => onLongPress(item) : undefined,
  delayLongPress: 350,
  ...(onLongPress ? noMenu : null),
});

const Tick = ({ on }) => {
  const s = useStyles(styles);
  const { c } = useTheme();
  return (
    <View style={s.tick}>
      <Icon name={on ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={on ? c.text : c.muted} />
    </View>
  );
};

const change = (item) => {
  const amount = changeOf(item);
  return Math.abs(amount) >= 0.005 ? amount : 0;
};

/** `showChange` puts how much the price moved where the printing would be. `eager` loads its picture straight away. */
export const GridCard = memo(function GridCard({ item, width, showChange, eager, ...rest }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const state = item.grade ? stateLabel(item) : item.condition && item.condition !== 'NM' ? item.condition : null;
  const moved = showChange ? change(item) : 0;
  return (
    <Pressable {...press({ item, ...rest })} style={(p) => [{ width }, held, p.pressed && { opacity: 0.75 }]}>
      {rest.selected ? <View style={s.chosen} /> : null}
      <View style={s.picture}>
        <CardImage uri={item.image} width={width} name={item.name} eager={eager} />
        {item.needsCheck ? (
          <View style={[s.badge, s.look]}>
            <Icon name="eye-outline" size={15} color="#ffffff" />
          </View>
        ) : null}
        {rest.selecting ? <Tick on={rest.selected} /> : null}
        <View style={s.badges} pointerEvents="none">
          {state ? (
            <View style={s.badge}>
              <Text style={s.badgeText}>{state}</Text>
            </View>
          ) : (
            <View />
          )}
          {item.quantity > 1 ? (
            <View style={s.badge}>
              <Text style={s.badgeText}>×{item.quantity}</Text>
            </View>
          ) : null}
        </View>
      </View>
      <View style={s.texts}>
        <Text style={s.name} numberOfLines={1}>
          {item.name}
        </Text>
        <Text style={[s.note, moved && { color: moved > 0 ? c.good : c.bad }]} numberOfLines={1}>
          {moved ? signedMoney(moved) : gridNote(item)}
        </Text>
        <Price item={item} style={s.price} light={s.about} />
      </View>
    </Pressable>
  );
});

export const ListCard = memo(function ListCard({ item, ...rest }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const moved = change(item);
  const details = [item.variantLabel, stateLabel(item), item.needsCheck && 'Needs a look'].filter(Boolean).join(' · ');
  return (
    <Pressable dataSet={{ inset: '' }} {...press({ item, ...rest })} style={(p) => [s.row, held, (p.pressed || p.hovered || rest.selected) && s.rowOn]}>
      {rest.selecting ? <Icon name={rest.selected ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={rest.selected ? c.text : c.muted} /> : null}
      <CardImage uri={item.image} width={44} name={item.name} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.rowName} numberOfLines={1}>
          {item.name}
        </Text>
        <Text style={s.rowSub} numberOfLines={1}>
          {[item.setName, item.number && `#${item.number}`].filter(Boolean).join(' ') || 'No set'}
        </Text>
        {details ? (
          <Text style={s.rowSub} numberOfLines={1}>
            {details}
          </Text>
        ) : null}
      </View>
      <View style={s.rowRight}>
        <Price item={item} style={s.rowPrice} light={s.about} />
        {item.quantity > 1 && item.price != null ? (
          <Text style={s.rowSmall}>
            {item.quantity} × {money(item.price)}
          </Text>
        ) : item.quantity > 1 ? (
          <Text style={s.rowSmall}>×{item.quantity}</Text>
        ) : null}
        {isOwnValue(item) ? <Text style={s.rowSmall}>Your value</Text> : moved ? <Text style={[s.rowSmall, { color: moved > 0 ? c.good : c.bad }]}>{signedMoney(moved)}</Text> : null}
      </View>
    </Pressable>
  );
});
