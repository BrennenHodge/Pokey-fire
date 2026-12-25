import React, { useEffect, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet } from 'react-native';
import { useReducedMotion } from '../portfolio/motion';

const s = StyleSheet.create({
  flash: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#ffffff', pointerEvents: 'none' },
});

/** A white blink over the camera when the owner takes a picture with the button. */
export function Flash() {
  const reduced = useReducedMotion();
  const [t] = useState(() => new Animated.Value(0.7));
  useEffect(() => {
    Animated.timing(t, { toValue: 0, duration: 300, easing: Easing.out(Easing.quad), useNativeDriver: Platform.OS !== 'web' }).start();
  }, [t]);
  return <Animated.View style={[s.flash, { opacity: reduced ? Animated.multiply(t, 0.4) : t }]} />;
}
