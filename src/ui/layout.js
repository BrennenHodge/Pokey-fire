import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { radius, space, type, useTheme } from '../theme';
import { Toggle } from './controls';
import { Icon } from './Icon';
import { useStyles } from './useStyles';

const styles = (c) => ({
  screen: { width: '100%', alignSelf: 'center', flexGrow: 1, padding: space.lg, paddingTop: space.sm, paddingBottom: space.xxl, gap: space.lg },
  titleBar: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingTop: space.xs },
  title: { ...type.title, color: c.text },
  sub: { ...type.small, color: c.muted },
  panel: { backgroundColor: c.panel, borderWidth: 1, borderColor: c.line, borderRadius: radius.lg, padding: space.lg, gap: space.md },
  flush: { padding: 0, gap: 0, overflow: 'hidden' },
  divider: { borderTopWidth: 1, borderColor: c.line },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: 10 },
  rowPressed: { backgroundColor: c.soft },
  rowTitle: { ...type.body, fontWeight: '500', color: c.text },
  rowRight: { ...type.small, color: c.muted },
  empty: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.sm },
  emptyIcon: { width: 72, height: 72, borderRadius: radius.pill, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm },
  emptyTitle: { ...type.heading, fontSize: 20, color: c.text, textAlign: 'center' },
  emptyText: { ...type.body, color: c.muted, textAlign: 'center', maxWidth: 360 },
});

/** A scrolling page with the standard margins. */
export function Screen({ children, maxWidth = 760, style, ...props }) {
  const s = useStyles(styles);
  return (
    <ScrollView keyboardShouldPersistTaps="handled" {...props} contentContainerStyle={[s.screen, { maxWidth }, style]}>
      {children}
    </ScrollView>
  );
}

export function ScreenTitle({ title, sub, right }) {
  const s = useStyles(styles);
  return (
    <View style={s.titleBar}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text role="heading" aria-level={1} style={s.title}>
          {title}
        </Text>
        {sub ? <Text style={s.sub}>{sub}</Text> : null}
      </View>
      {right}
    </View>
  );
}

/** `flush` is for a list of Rows: edge to edge, with a hairline between them. */
export function Panel({ children, flush, style }) {
  const s = useStyles(styles);
  if (!flush) return <View style={[s.panel, style]}>{children}</View>;
  return (
    <View style={[s.panel, s.flush, style]} dataSet={{ inset: '' }}>
      {React.Children.toArray(children).map((child, i) => (
        <View key={child.key ?? i} style={i > 0 && s.divider}>
          {child}
        </View>
      ))}
    </View>
  );
}

/** `right` is text or an element; a row that opens something gets an arrow when there is none. */
export function Row({ title, sub, right, icon, onPress, danger }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const color = danger ? c.bad : c.text;
  const body = (
    <>
      {icon ? <Icon name={icon} size={22} color={danger ? c.bad : c.muted} /> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[s.rowTitle, { color }]}>{title}</Text>
        {sub ? <Text style={s.sub}>{sub}</Text> : null}
      </View>
      {typeof right === 'string' ? <Text style={s.rowRight}>{right}</Text> : right}
      {onPress && (right == null || typeof right === 'string') ? <Icon name="chevron-forward" size={18} color={c.muted} /> : null}
    </>
  );
  if (!onPress) return <View style={s.row}>{body}</View>;
  return (
    <Pressable role="button" onPress={onPress} style={(p) => [s.row, (p.pressed || p.hovered) && s.rowPressed]}>
      {body}
    </Pressable>
  );
}

/**
 * A row that turns on and off wherever it's tapped. The switch itself only answers to the keyboard
 * and screen readers, so one tap can't count twice.
 */
export function ToggleRow({ title, sub, icon, value, onChange, busy }) {
  const flip = busy ? undefined : () => onChange(!value);
  return (
    <Pressable onPress={flip} tabIndex={-1} accessible={false}>
      <Row
        icon={icon}
        title={title}
        sub={sub}
        right={
          <View style={{ pointerEvents: 'none' }} onClick={(e) => e.stopPropagation()}>
            <Toggle label={title} value={value} onChange={onChange} disabled={busy} />
          </View>
        }
      />
    </Pressable>
  );
}

export function EmptyState({ icon, title, text, action }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  return (
    <View style={s.empty}>
      {icon ? (
        <View style={s.emptyIcon}>
          <Icon name={icon} size={32} color={c.muted} />
        </View>
      ) : null}
      <Text role="heading" aria-level={2} style={s.emptyTitle}>
        {title}
      </Text>
      {text ? <Text style={s.emptyText}>{text}</Text> : null}
      {action ? <View style={{ marginTop: space.md, alignSelf: 'stretch', maxWidth: 360, width: '100%', marginHorizontal: 'auto' }}>{action}</View> : null}
    </View>
  );
}
