// The most valuable cards held like a hand of cards, best one in the middle.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, View } from 'react-native';
import { hiRes } from '../portfolio';
import HoloCard from './HoloCard';
import { useReducedMotion } from './motion';
import { priceLabel } from './worth';

const web = Platform.OS === 'web';

/** `items` are ranked, most valuable first (up to five). */
export default function CardFan({ items, width, cardWidth, onOpen }) {
  const n = items.length;
  const reduced = useReducedMotion();
  const deal = useRef(new Animated.Value(0)).current;
  const [raised, setRaised] = useState(null);

  useEffect(() => {
    if (reduced === null) return;
    if (reduced) deal.setValue(1);
    else Animated.timing(deal, { toValue: 1, duration: 600, delay: 80, easing: Easing.out(Easing.cubic), useNativeDriver: !web }).start();
  }, [reduced, deal]);

  const cw = cardWidth;
  const ch = Math.round(cw * (88 / 63));
  // The outer cards are turned, so leave room for their corners inside the frame.
  const step = n > 1 ? Math.min(cw * 0.5, (width - cw * 1.06) / (n - 1)) : 0;
  const drop = ch * 0.03;

  // Seats from the middle outwards, so rank 1 sits in the centre, 2 and 3 beside it.
  const seats = useMemo(() => {
    const offsets = Array.from({ length: n }, (_, i) => i - (n - 1) / 2);
    return offsets.sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
  }, [n]);

  return (
    <View style={{ width, height: Math.round(ch * 1.06) + 20 }}>
      {items.map((item, rank) => {
        const o = seats[rank];
        const far = Math.abs(o);
        const lifted = raised === rank;
        return (
          <Animated.View
            key={item.id}
            style={{
              position: 'absolute',
              left: (width - cw) / 2,
              top: 8,
              zIndex: lifted ? 30 : 20 - rank,
              transform: [
                { translateX: deal.interpolate({ inputRange: [0, 1], outputRange: [0, o * step] }) },
                { translateY: deal.interpolate({ inputRange: [0, 1], outputRange: [0, o * o * drop] }) },
                { rotate: deal.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${o * 6}deg`] }) },
                { scale: 1 - far * 0.08 },
              ],
            }}
          >
            <Pressable
              onPress={() => onOpen?.(item)}
              onHoverIn={() => setRaised(rank)}
              onHoverOut={() => setRaised((r) => (r === rank ? null : r))}
              onFocus={() => setRaised(rank)}
              onBlur={() => setRaised((r) => (r === rank ? null : r))}
              role="button"
              aria-label={`Look at ${item.name}, ${priceLabel(item)}`}
              style={({ pressed }) => [
                { borderRadius: cw * 0.045, transform: [{ translateY: lifted ? -ch * 0.04 : 0 }, { scale: pressed ? 0.97 : 1 }] },
                web && { cursor: 'pointer' },
                web && !reduced && { transitionProperty: 'transform', transitionDuration: '180ms', transitionTimingFunction: 'ease-out' },
              ]}
            >
              <HoloCard uri={hiRes(item.image)} preview={item.image} width={cw} name={item.name} caption={item.setName} interactive sweep={rank === 0} eager />
            </Pressable>
          </Animated.View>
        );
      })}
    </View>
  );
}
