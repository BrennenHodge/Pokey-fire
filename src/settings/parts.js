// Pieces the settings pages share.
import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { radius, space, type, useTheme } from '../theme';
import { Icon, Panel, useStyles } from '../ui';

const styles = (c) => ({
  groupTitle: { ...type.small, fontWeight: '600', color: c.muted, paddingHorizontal: space.xs },
  note: { ...type.small, color: c.muted, paddingHorizontal: space.xs },
  field: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm },
  fieldLabel: { ...type.body, fontWeight: '500', color: c.text },
  help: { ...type.small, color: c.muted },
  question: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: 10 },
  pressed: { backgroundColor: c.soft },
  answer: { paddingHorizontal: space.lg, paddingTop: space.xs, paddingBottom: space.lg, gap: space.sm, alignItems: 'flex-start' },
  step: { flexDirection: 'row', gap: space.md },
  stepNumber: { width: 28, height: 28, borderRadius: radius.pill, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' },
  stepDigit: { ...type.small, fontWeight: '700', color: c.text },
  stepText: { ...type.body, color: c.text, flex: 1, paddingTop: 2 },
});

/** A titled list of rows, or with `plain` anything else. `note` is a line under it. */
export function Group({ title, note, plain, children }) {
  const s = useStyles(styles);
  return (
    <View style={{ gap: space.sm }}>
      {title ? (
        <Text role="heading" aria-level={2} style={s.groupTitle}>
          {title}
        </Text>
      ) : null}
      {plain ? children : <Panel flush>{children}</Panel>}
      {note ? <Text style={s.note}>{note}</Text> : null}
    </View>
  );
}

/** A setting with its control underneath, inside a Group. */
export function Field({ label, help, children }) {
  const s = useStyles(styles);
  return (
    <View style={s.field}>
      <Text style={s.fieldLabel} aria-hidden>
        {label}
      </Text>
      {children}
      {help ? <Text style={s.help}>{help}</Text> : null}
    </View>
  );
}

/** A question that opens to show its answer, inside a Group. */
export function Question({ title, icon, children }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View>
      <View role="heading" aria-level={3}>
        <Pressable role="button" aria-expanded={open} onPress={() => setOpen(!open)} style={(p) => [s.question, (p.pressed || p.hovered) && s.pressed]}>
          {icon ? <Icon name={icon} size={22} color={c.muted} /> : null}
          <Text style={[s.fieldLabel, { flex: 1 }]}>{title}</Text>
          <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={c.muted} />
        </Pressable>
      </View>
      {open ? <View style={s.answer}>{children}</View> : null}
    </View>
  );
}

export function Steps({ steps }) {
  const s = useStyles(styles);
  return (
    <View role="list" style={{ gap: space.md }}>
      {steps.map((text, i) => (
        <View key={text} role="listitem" style={s.step}>
          <View style={s.stepNumber}>
            <Text style={s.stepDigit}>{i + 1}</Text>
          </View>
          <Text style={s.stepText}>{text}</Text>
        </View>
      ))}
    </View>
  );
}

/** The time, kept current for "2 minutes ago". */
export function useNow(active = true) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

/** useTheme's colour for a status. */
export const toneColor = (c, tone) => ({ good: c.good, bad: c.bad, warn: c.warn })[tone] ?? c.muted;
