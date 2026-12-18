// Things you press or type into. Every target is at least 44 px tall.
import React, { useId, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { radius, space, tabular, type, useTheme } from '../theme';
import { Icon } from './Icon';
import { useWide } from './platform';
import { useStyles } from './useStyles';

const styles = (c) => ({
  button: { minHeight: 48, paddingVertical: 12, paddingHorizontal: 20, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: space.sm, },
  buttonText: { ...type.label, fontSize: 16, textAlign: 'center', flexShrink: 1 },
  off: { opacity: 0.4 },
  iconButton: { width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  soft: { backgroundColor: c.soft },
  chip: { minHeight: 44, paddingVertical: 6, paddingHorizontal: space.lg, borderRadius: radius.md, borderWidth: 1, borderColor: c.line, backgroundColor: c.panel, alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: c.soft, borderColor: c.soft },
  chipLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  badge: { position: 'absolute', top: 4, right: 4, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: c.text },
  badgeText: { fontSize: 11, lineHeight: 14, fontWeight: '700', color: c.bg },
  chipHover: { borderColor: c.field },
  chipText: { ...type.small, fontWeight: '500', color: c.muted },
  chipLabel: { color: c.text },
  chipSub: { ...type.caption, ...tabular, fontWeight: '500', color: c.muted },
  strong: { color: c.text, fontWeight: '700' },
  chipRow: { flexDirection: 'row', gap: space.sm },
  // Undoes the page margin for the scroller, and puts it back inside.
  chipScroller: { flexGrow: 0, marginHorizontal: -space.lg },
  chipScrolled: { paddingHorizontal: space.lg },
  segments: { flexDirection: 'row', padding: 3, gap: 3, borderRadius: radius.md + 3, borderWidth: 1, borderColor: c.line, backgroundColor: c.panel },
  segment: { flex: 1, minHeight: 44, paddingHorizontal: space.sm, borderRadius: radius.md, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' },
  label: { ...type.small, fontWeight: '600', color: c.text },
  field: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: 14, borderRadius: radius.md, borderWidth: 1, borderColor: c.field, backgroundColor: c.panel },
  fieldFocus: { borderColor: c.accentText, boxShadow: `0px 0px 0px 1px ${c.accentText}` },
  fieldBad: { borderColor: c.bad },
  // 16 px keeps iPhones from zooming in on focus.
  input: { flex: 1, minWidth: 0, color: c.text, fontSize: 16, paddingVertical: 12, outlineStyle: 'none' },
  help: { ...type.small, color: c.muted },
});

export function Button({ label, icon, onPress, secondary, danger, loading, disabled, style }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  let [normal, pressed, color] = [c.accent, c.accentPressed, c.onAccent];
  if (disabled) [normal, pressed, color] = [c.soft, c.soft, c.muted];
  else if (secondary) [normal, pressed, color] = [c.soft, c.softPressed, danger ? c.bad : c.text];
  else if (danger) [normal, pressed, color] = [c.danger, c.danger, c.onAccent];
  return (
    <Pressable
      role="button"
      aria-busy={Boolean(loading)}
      disabled={disabled || loading}
      onPress={onPress}
      style={(p) => [s.button, { backgroundColor: p.pressed || p.hovered ? pressed : normal }, style]}
    >
      {loading ? <ActivityIndicator size="small" color={color} /> : icon ? <Icon name={icon} size={20} color={color} /> : null}
      <Text style={[s.buttonText, { color }]}>{label}</Text>
    </Pressable>
  );
}

/** `badge` is a number at its corner; 0 shows none. */
export function IconButton({ icon, label, onPress, color, disabled, badge, style }) {
  const s = useStyles(styles);
  return (
    <Pressable role="button" aria-label={label} onPress={onPress} disabled={disabled} style={(p) => [s.iconButton, (p.pressed || p.hovered) && s.soft, disabled && s.off, style]}>
      <Icon name={icon} size={24} color={color} />
      {badge ? (
        <View style={s.badge} pointerEvents="none" aria-hidden>
          <Text style={s.badgeText}>{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/** `sub` is a second line, such as a price; `dot` a colour before the label, `count` and `icon` go after it, and `spoken` is for screen readers. */
export function Chip({ label, sub, selected, dot, count, icon, spoken, onPress, style }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  return (
    <Pressable role="button" aria-label={spoken} aria-pressed={icon ? undefined : Boolean(selected)} dataSet={{ inset: '' }} onPress={onPress} style={(p) => [s.chip, p.hovered && s.chipHover, (selected || p.pressed) && s.chipOn, style]}>
      <View style={s.chipLine}>
        {dot ? <View style={[s.dot, { backgroundColor: dot }]} /> : null}
        <Text style={[s.chipText, count != null && s.chipLabel, selected && s.strong]}>{label}</Text>
        {count != null ? <Text style={s.chipSub}>{count.toLocaleString('en-US')}</Text> : null}
        {icon ? <Icon name={icon} size={16} color={c.muted} /> : null}
      </View>
      {sub ? <Text style={[s.chipSub, selected && s.strong]}>{sub}</Text> : null}
    </Pressable>
  );
}

/** Chips on one line that scrolls sideways to the screen's edges, or wrapped onto several lines with `wrap`. */
export function ChipRow({ children, wrap, style }) {
  const s = useStyles(styles);
  const wide = useWide();
  // A row to swipe along is no use to a mouse.
  if (wrap || wide) return <View style={[s.chipRow, { flexWrap: 'wrap' }, style]}>{children}</View>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={s.chipScroller} contentContainerStyle={[s.chipRow, s.chipScrolled, style]}>
      {children}
    </ScrollView>
  );
}

export function Segmented({ options, value, onChange, label, style }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  return (
    <View role="group" aria-label={label} style={[s.segments, style]}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable key={o.key} role="button" aria-pressed={on} aria-label={o.label} onPress={() => onChange(o.key)} style={(p) => [s.segment, (on || p.pressed) && s.soft]}>
            {o.icon ? <Icon name={o.icon} size={18} color={on ? c.text : c.muted} /> : null}
            <Text style={[s.chipText, on && s.strong]} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** An on/off switch, usually as the `right` of a Row. */
export function Toggle({ label, value, onChange, disabled }) {
  const { c } = useTheme();
  return <Switch aria-label={label} value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: c.accent, false: c.field }} thumbColor="#ffffff" activeThumbColor="#ffffff" />;
}

/** A labelled text field. Other props (value, onChangeText, keyboardType...) go to the input. */
export function TextField({ label, help, error, icon, right, style, inputStyle, ref, ...input }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const [focused, setFocused] = useState(false);
  const note = error || help;
  const noteId = useId();
  return (
    <View style={[{ gap: 6 }, style]}>
      {label ? (
        <Text style={s.label} aria-hidden>
          {label}
        </Text>
      ) : null}
      <View style={[s.field, error && s.fieldBad, focused && s.fieldFocus]}>
        {icon ? <Icon name={icon} size={20} color={c.muted} /> : null}
        <TextInput
          ref={ref}
          aria-label={label || input.placeholder}
          aria-invalid={Boolean(error)}
          aria-describedby={note ? noteId : undefined}
          placeholderTextColor={c.muted}
          selectionColor={c.accentText}
          {...input}
          onFocus={(e) => {
            setFocused(true);
            input.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            input.onBlur?.(e);
          }}
          style={[s.input, inputStyle]}
        />
        {right}
      </View>
      {note ? (
        <Text id={noteId} role={error ? 'alert' : undefined} style={[s.help, error && { color: c.bad }]}>
          {note}
        </Text>
      ) : null}
    </View>
  );
}
