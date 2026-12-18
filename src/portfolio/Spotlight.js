// One card at a time, as big as it fits, on a dark page. Step through the collection from the most
// valuable card down.
import React, { useEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { itemValue } from '../collection';
import { useNav } from '../nav';
import { byCopyPrice, hiRes } from '../portfolio';
import { useItems } from '../store';
import { palettes, space, tabular, type } from '../theme';
import { Button, FullScreen, IconButton } from '../ui';
import HoloCard from './HoloCard';
import { isOwnValue, priceLabel, stateLabel } from './worth';

const SWIPE = 56; // px sideways that counts as a swipe

// The page is dark in both themes.
const c = palettes.dark;
const s = StyleSheet.create({
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.xl, padding: space.lg },
  texts: { alignItems: 'center', gap: space.xs, maxWidth: 420, minHeight: 138 },
  name: { ...type.title, fontSize: 24, lineHeight: 30, color: c.text, textAlign: 'center' },
  muted: { ...type.small, color: c.muted, textAlign: 'center' },
  value: { ...type.title, ...tabular, color: c.text, marginTop: space.xs },
  steps: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, minHeight: 48 },
  step: { backgroundColor: c.soft, width: 48, height: 48 },
});

/** `items` is someone else's shared collection; without it, the card is one of your own. */
export default function Spotlight({ itemId, items: shared, onClose }) {
  const { width, height } = useWindowDimensions();
  const { open } = useNav();
  const own = useItems();
  const ranked = useMemo(() => [...(shared || own)].sort(byCopyPrice), [shared, own]);
  const [shownId, setShownId] = useState(itemId);
  const place = ranked.findIndex((i) => i.id === shownId);
  const item = ranked[place];

  // Its last copy was removed.
  useEffect(() => {
    if (!item) onClose();
  }, [item, onClose]);

  const last = ranked.length - 1;
  const go = (step) => setShownId((id) => ranked[Math.min(last, Math.max(0, ranked.findIndex((i) => i.id === id) + step))]?.id ?? id);
  useEffect(() => {
    if (Platform.OS !== 'web') return undefined;
    const onKey = (e) => {
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const [touch, setTouch] = useState(null);
  const swipe = {
    onTouchStart: (e) => setTouch({ x: e.nativeEvent.pageX ?? e.nativeEvent.touches[0].pageX, y: e.nativeEvent.pageY ?? e.nativeEvent.touches[0].pageY }),
    onTouchEnd: (e) => {
      const end = e.nativeEvent.changedTouches?.[0] ?? e.nativeEvent;
      const dx = touch ? end.pageX - touch.x : 0;
      if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(end.pageY - touch.y)) go(dx < 0 ? 1 : -1);
      setTouch(null);
    },
  };

  if (!item) return null;
  const cardWidth = Math.round(Math.max(150, Math.min(340, width - 72, (height - 400) * (63 / 88))));
  const footer = (
    <>
      <View style={s.steps}>
        <IconButton icon="chevron-back" label="Previous card" disabled={place === 0} onPress={() => go(-1)} style={s.step} />
        <Text style={[s.muted, { minWidth: 110 }]} role="status" aria-live="polite">
          {(place + 1).toLocaleString('en-US')} of {ranked.length.toLocaleString('en-US')}
        </Text>
        <IconButton icon="chevron-forward" label="Next card" disabled={place === last} onPress={() => go(1)} style={s.step} />
      </View>
      {shared ? null : <Button secondary label="Details" onPress={() => open('card', { itemId: item.id })} />}
    </>
  );

  return (
    <FullScreen dark label={item.name} onClose={onClose} scroll={false} footer={ranked.length > 1 || !shared ? footer : null}>
      <View style={s.page} {...swipe}>
        <View key={item.id} dataSet={{ fx: 'fade' }}>
          <HoloCard uri={hiRes(item.image)} preview={item.image} width={cardWidth} name={item.name} caption={item.setName} interactive sweep sweepDelay={0.25} eager />
        </View>
        <View style={s.texts}>
          <Text style={s.name} numberOfLines={2}>
            {item.name}
          </Text>
          <Text style={s.muted} numberOfLines={2}>
            {[[item.setName, item.number && `#${item.number}`].filter(Boolean).join(' '), item.variantLabel, stateLabel(item)].filter(Boolean).join(' · ')}
          </Text>
          <Text style={s.value}>{priceLabel(item)}</Text>
          {isOwnValue(item) && !shared ? <Text style={s.muted}>Your value</Text> : null}
          {item.quantity > 1 && item.price != null ? (
            <Text style={s.muted}>
              {item.quantity} copies, {priceLabel(item, itemValue(item))} together
            </Text>
          ) : null}
        </View>
      </View>
    </FullScreen>
  );
}
