import React, { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Platform, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, space, type, useTheme } from '../theme';
import { Appear } from './Appear';
import { IconButton } from './controls';
import { Icon } from './Icon';
import { fill } from './platform';
import { useStyles } from './useStyles';

const styles = (c) => ({
  place: { ...fill, top: undefined, alignItems: 'center', paddingHorizontal: space.md },
  toast: { width: '100%', maxWidth: 480, minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingLeft: space.lg, paddingRight: space.xs, backgroundColor: c.inverse, borderRadius: radius.md, boxShadow: c.lift },
  text: { ...type.small, fontSize: 15, color: c.onInverse, flex: 1, paddingVertical: space.md },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space.md, borderRadius: radius.sm },
  actionText: { ...type.label, color: c.inverseAccent },
});

const ToastContext = createContext(() => {});

/** toast(message, { action: { label, onPress }, tone: 'info' | 'bad', sticky }). `sticky` stays until dismissed. */
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(1);

  // One at a time: a new message replaces the last, and a sticky one waits underneath.
  const toast = useCallback((message, options = {}) => {
    const item = { id: nextId.current++, message, ...options };
    setToasts((all) => [...all.filter((t) => t.sticky && !item.sticky), item]);
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message);
  }, []);
  const dismiss = useCallback((id) => setToasts((all) => all.filter((t) => t.id !== id)), []);

  return (
    <ToastContext.Provider value={toast}>
      <ToastState.Provider value={{ current: toasts.at(-1), dismiss }}>{children}</ToastState.Provider>
    </ToastContext.Provider>
  );
}

const ToastState = createContext({ current: null, dismiss() {} });

// What's on top (added last) decides where toasts go, so they never cover its buttons.
const claims = new Map();
const watchers = new Set();
const watch = (fn) => {
  watchers.add(fn);
  return () => watchers.delete(fn);
};
const topClaim = () => [...claims.values()].at(-1) ?? null;

/**
 * Keeps toasts off the bottom `room` px of the screen while mounted. 'top' puts them at the top instead, and null
 * leaves it to the page underneath. `aboveTabs` is for a tab's own page: its room starts above the tab bar.
 */
export function useToastRoom(room, { aboveTabs = false } = {}) {
  const [id] = useState(() => ({}));
  useEffect(() => {
    if (room == null) claims.delete(id);
    else claims.set(id, { room, aboveTabs });
    watchers.forEach((fn) => fn());
  }, [id, room, aboveTabs]);
  useEffect(
    () => () => {
      claims.delete(id);
      watchers.forEach((fn) => fn());
    },
    [id],
  );
}

/** Where toasts show. `bottom` is the height of the tab bar, if there is one. Goes last in the app so it sits above everything. */
export function ToastHost({ bottom = 0 }) {
  const s = useStyles(styles);
  const insets = useSafeAreaInsets();
  const { current, dismiss } = useContext(ToastState);
  const claim = useSyncExternalStore(watch, topClaim, topClaim);
  const tabs = bottom + insets.bottom;
  const room = claim ? claim.room + (claim.aboveTabs ? tabs : 0) : tabs;
  const place = claim?.room === 'top' ? { top: insets.top + space.md, bottom: undefined } : { paddingBottom: room + space.md };
  return (
    <View role="status" aria-live="polite" pointerEvents="box-none" style={[s.place, place]}>
      {current ? <Toast key={current.id} {...current} onDone={() => dismiss(current.id)} /> : null}
    </View>
  );
}

function Toast({ message, action, tone, sticky, onDone }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const [held, setHeld] = useState(false); // under the pointer or focused: don't vanish mid-tap
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    if (sticky || held) return undefined;
    const timer = setTimeout(() => done.current(), action ? 7000 : 4000);
    return () => clearTimeout(timer);
  }, [sticky, held, action]);

  return (
    <Appear style={s.toast} onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      {tone === 'bad' ? <Icon name="alert-circle" size={20} color={c.inverseBad} /> : null}
      <Text style={s.text}>{message}</Text>
      {action ? (
        <Pressable
          role="button"
          style={s.action}
          onPress={() => {
            onDone();
            action.onPress();
          }}
        >
          <Text style={s.actionText}>{action.label}</Text>
        </Pressable>
      ) : null}
      {sticky ? <IconButton icon="close" label="Dismiss" color={c.onInverse} onPress={onDone} /> : null}
    </Appear>
  );
}
