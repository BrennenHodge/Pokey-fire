import React, { useRef, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { radius, tabular, type, useTheme } from '../theme';
import { Icon, useStyles } from '../ui';

const styles = (c) => ({
  box: { height: 48, flexDirection: 'row', alignItems: 'center', borderRadius: radius.md, borderWidth: 1, borderColor: c.line, backgroundColor: c.panel, overflow: 'hidden' },
  step: { width: 44, height: 46, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: c.soft },
  focus: { borderColor: c.accentText, boxShadow: `0px 0px 0px 1px ${c.accentText}` },
  off: { opacity: 0.35 },
  // 16 px keeps iPhones from zooming in on focus.
  input: { ...type.label, ...tabular, fontSize: 16, lineHeight: undefined, color: c.text, textAlign: 'center', padding: 0, height: 46, outlineStyle: 'none' },
});

/**
 * How many copies. `onChange(n)` may return a promise; what was asked for shows until it's done, so fast
 * taps add up. With `onRemove`, going below one removes the card.
 */
export function Stepper({ value, onChange, onRemove, max = 9999 }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const [asked, setAsked] = useState(null);
  const [typed, setTyped] = useState(null);
  const [focused, setFocused] = useState(false);
  const latest = useRef(null);
  const count = asked ?? value;

  async function ask(n) {
    if (n < 1) {
      onRemove?.();
      return;
    }
    const next = Math.min(max, n);
    latest.current = next;
    setAsked(next);
    try {
      await onChange(next);
    } finally {
      if (latest.current === next) setAsked(null);
    }
  }
  function finishTyping() {
    const n = typed?.trim() ? parseInt(typed, 10) : NaN;
    setTyped(null);
    if (Number.isFinite(n) && n !== count) ask(n);
  }

  const removing = count <= 1 && onRemove;
  const step = (icon, label, n, disabled) => (
    <Pressable role="button" aria-label={label} disabled={disabled} onPress={() => ask(n)} style={(p) => [s.step, (p.pressed || p.hovered) && s.pressed, disabled && s.off]}>
      <Icon name={icon} size={20} color={c.text} />
    </Pressable>
  );
  return (
    <View role="group" aria-label="Copies" dataSet={{ inset: '' }} style={[s.box, focused && s.focus]}>
      {step(removing ? 'trash-outline' : 'remove', removing ? 'Remove from collection' : 'One copy fewer', count - 1, count <= 1 && !onRemove)}
      <TextInput
        aria-label="Number of copies"
        inputMode="numeric"
        maxLength={4}
        selectTextOnFocus
        value={typed ?? String(count)}
        onChangeText={(t) => setTyped(t.replace(/\D/g, ''))}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          finishTyping();
        }}
        onSubmitEditing={finishTyping}
        style={[s.input, { width: Math.max(44, 20 + String(count).length * 10) }]}
      />
      {step('add', 'One copy more', count + 1, count >= max)}
    </View>
  );
}
