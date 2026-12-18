// Pull to refresh in the browser, which react-native-web doesn't have. Every page that uses it has a
// refresh button too.
import React, { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { useTheme } from '../theme';
import { Icon } from '../ui';

const SLACK = 12; // px of pull before anything shows
const TRIGGER = 64; // px the indicator travels before letting go refreshes

export function usePull({ scroller, refreshing, onRefresh }) {
  const { c } = useTheme();
  const puck = useRef(null);
  const latest = useRef(onRefresh);
  const on = Boolean(onRefresh);
  useEffect(() => {
    latest.current = refreshing ? null : onRefresh;
  });

  useEffect(() => {
    const node = on ? scroller.current?.getScrollableNode() : null;
    if (!node) return undefined;
    let start = null;
    let pulled = 0;
    const show = (distance, settle) => {
      pulled = distance;
      const { style } = puck.current;
      style.transition = settle ? 'transform 180ms ease-out, opacity 180ms ease-out' : 'none';
      style.opacity = String(Math.min(1, distance / (TRIGGER * 0.6)));
      style.transform = `translateY(${distance - 44}px) rotate(${Math.round(distance * 4)}deg)`;
    };
    const begin = (e) => {
      start = e.touches.length === 1 && node.scrollTop <= 0 && latest.current ? e.touches[0].clientY : null;
    };
    const move = (e) => {
      if (start == null) return;
      const distance = e.touches[0].clientY - start - SLACK;
      if (distance < -SLACK || node.scrollTop > 0) {
        start = null;
        show(0, true);
      } else if (distance > 0) show(Math.min(TRIGGER * 1.25, distance * 0.5));
      else if (pulled) show(0);
    };
    const end = (e) => {
      if (start == null) return;
      start = null;
      if (pulled >= TRIGGER && e.type === 'touchend') latest.current?.();
      show(0, true);
    };
    const passive = { passive: true };
    node.style.overscrollBehaviorY = 'contain';
    node.addEventListener('touchstart', begin, passive);
    node.addEventListener('touchmove', move, passive);
    node.addEventListener('touchend', end, passive);
    node.addEventListener('touchcancel', end, passive);
    return () => {
      node.removeEventListener('touchstart', begin);
      node.removeEventListener('touchmove', move);
      node.removeEventListener('touchend', end);
      node.removeEventListener('touchcancel', end);
    };
  }, [scroller, on]);

  const indicator = on ? (
    <View aria-hidden pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 20, alignItems: 'center' }}>
      <View ref={puck} style={{ width: 40, height: 40, borderRadius: 20, opacity: 0, transform: [{ translateY: -44 }], alignItems: 'center', justifyContent: 'center', backgroundColor: c.raised, boxShadow: c.lift }}>
        <Icon name="refresh" size={20} />
      </View>
    </View>
  ) : null;
  return { indicator, refreshControl: undefined };
}
