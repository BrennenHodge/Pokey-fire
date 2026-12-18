// What the owner sees when a card is taken and when it's found: the photo flying into the tray, and a tick.
import React, { useEffect, useState } from 'react';
import { Animated, Easing, Image, Platform, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from '../portfolio/motion';
import { Icon } from '../ui';

const native = Platform.OS !== 'web';
const GREEN = '#22c55e';
const WHITE = '#ffffff';

const s = StyleSheet.create({
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, pointerEvents: 'none' },
  shot: { position: 'absolute', borderRadius: 10, borderWidth: 2, borderColor: WHITE, backgroundColor: '#111318', overflow: 'hidden', boxShadow: '0px 10px 28px rgba(0,0,0,0.55)' },
  ring: { position: 'absolute', borderRadius: 8, borderWidth: 3, borderColor: GREEN },
  badge: { position: 'absolute', alignItems: 'center', gap: 8 },
  tick: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', backgroundColor: GREEN, boxShadow: '0px 6px 24px rgba(34,197,94,0.55)' },
  price: { height: 34, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 17, backgroundColor: 'rgba(0,0,0,0.78)' },
  priceText: { color: WHITE, fontSize: 17, lineHeight: 22, fontWeight: '700', fontVariant: ['tabular-nums'] },
  glow: { position: 'absolute', borderRadius: 16, borderWidth: 3, borderColor: GREEN, boxShadow: '0px 0px 26px rgba(34,197,94,0.75)' },
  flash: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: WHITE, pointerEvents: 'none' },
});

/** A white blink over the camera when a picture is taken. */
export function Flash() {
  const reduced = useReducedMotion();
  const [t] = useState(() => new Animated.Value(0.85));
  useEffect(() => {
    Animated.timing(t, { toValue: 0, duration: 340, easing: Easing.out(Easing.quad), useNativeDriver: native }).start();
  }, [t]);
  return <Animated.View style={[s.flash, { opacity: reduced ? Animated.multiply(t, 0.4) : t }]} />;
}

const center = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/**
 * The photo just taken, lifting off the frame and dropping into the tray.
 * from: the frame, to: where the tray shows the newest card, both in this box's pixels. onDone when it has landed.
 */
export function Flight({ uri, from, to, onDone }) {
  const reduced = useReducedMotion();
  const [pop] = useState(() => new Animated.Value(0));
  const [fly] = useState(() => new Animated.Value(0));
  const [land] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reduced == null) return undefined;
    if (reduced) {
      const timer = setTimeout(onDone, 0);
      return () => clearTimeout(timer);
    }
    const run = Animated.sequence([
      Animated.timing(pop, { toValue: 1, duration: 130, easing: Easing.out(Easing.back(2)), useNativeDriver: native }),
      Animated.timing(fly, { toValue: 1, duration: 470, easing: Easing.inOut(Easing.cubic), useNativeDriver: native }),
      Animated.timing(land, { toValue: 1, duration: 360, easing: Easing.out(Easing.quad), useNativeDriver: native }),
    ]);
    run.start(({ finished }) => finished && onDone());
    return () => run.stop();
  }, [reduced, pop, fly, land]);

  if (reduced !== false || !uri) return null;
  const a = center(from);
  const b = center(to);
  const end = to.w / from.w;
  const scale = Animated.add(pop.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] }), fly.interpolate({ inputRange: [0, 1], outputRange: [0, end - 1.06] }));
  const translateX = fly.interpolate({ inputRange: [0, 1], outputRange: [0, b.x - a.x] });
  // Up a little first, then down into the tray.
  const translateY = fly.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, -14, b.y - a.y] });
  const rotate = fly.interpolate({ inputRange: [0, 0.5, 1], outputRange: ['0deg', '-7deg', '0deg'] });
  const opacity = Animated.subtract(1, land.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 1, 1] }));
  return (
    <View style={s.fill}>
      <Animated.View style={[s.shot, { left: from.x, top: from.y, width: from.w, height: from.h, opacity, transform: [{ translateX }, { translateY }, { scale }, { rotate }] }]}>
        <Image source={{ uri }} resizeMode="cover" style={{ width: '100%', height: '100%' }} />
      </Animated.View>
      <Animated.View
        style={[
          s.ring,
          {
            left: to.x - 3,
            top: to.y - 3,
            width: to.w + 6,
            height: to.h + 6,
            opacity: land.interpolate({ inputRange: [0, 0.05, 1], outputRange: [0, 1, 0] }),
            transform: [{ scale: land.interpolate({ inputRange: [0, 1], outputRange: [1, 1.7] }) }],
          },
        ]}
      />
    </View>
  );
}

/** A tick over the frame, and what the card is worth, when it's been found. rect: the frame. price: text, or null. */
export function Found({ rect, price }) {
  const reduced = useReducedMotion();
  const [t] = useState(() => new Animated.Value(0));
  const [fade] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const run = Animated.sequence([
      reduced
        ? Animated.timing(t, { toValue: 1, duration: 120, useNativeDriver: native })
        : Animated.spring(t, { toValue: 1, friction: 5, tension: 160, useNativeDriver: native }),
      Animated.delay(620),
      Animated.timing(fade, { toValue: 0, duration: 260, useNativeDriver: native }),
    ]);
    run.start();
    return () => run.stop();
  }, [t, fade, reduced]);

  const scale = reduced ? 1 : t.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] });
  const opacity = Animated.multiply(t.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' }), fade);
  return (
    <View style={s.fill}>
      <Animated.View style={[s.glow, { left: rect.x - 3, top: rect.y - 3, width: rect.w + 6, height: rect.h + 6, opacity }]} />
      <Animated.View style={[s.badge, { left: rect.x, width: rect.w, top: rect.y + rect.h / 2 - 38, opacity, transform: [{ scale }] }]}>
        <View style={s.tick}>
          <Icon name="checkmark" size={46} color={WHITE} />
        </View>
        {price ? (
          <View style={s.price}>
            <Text style={s.priceText}>{price}</Text>
          </View>
        ) : null}
      </Animated.View>
    </View>
  );
}
