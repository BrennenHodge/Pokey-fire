import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing } from 'react-native';

let reduced = false;
AccessibilityInfo.isReduceMotionEnabled().then((on) => {
  reduced = on;
});

const TRAVEL = { rise: 24, sheet: 320, fade: 0 };

/** Plays a short entrance when mounted. kind: 'rise' | 'sheet' | 'fade'. */
export function Appear({ kind = 'rise', style, children, ...props }) {
  const [t] = useState(() => new Animated.Value(reduced ? 1 : 0));
  useEffect(() => {
    Animated.timing(t, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [t]);
  const translateY = t.interpolate({ inputRange: [0, 1], outputRange: [TRAVEL[kind], 0] });
  return (
    <Animated.View {...props} style={[style, { opacity: kind === 'sheet' ? 1 : t, transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
}

/** Loading shimmer: fades its box in and out. */
export function Pulse({ style }) {
  const [t] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (reduced) return undefined;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(t, { toValue: 0.5, duration: 800, useNativeDriver: true }),
        Animated.timing(t, { toValue: 1, duration: 800, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [t]);
  return <Animated.View style={[style, { opacity: t }]} />;
}
