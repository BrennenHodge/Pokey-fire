import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { space, type, useTheme } from '../theme';
import { Icon, useStyles } from '../ui';

const styles = (c) => ({
  head: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: 10 },
  pressed: { backgroundColor: c.soft },
  title: { ...type.body, lineHeight: 22, fontWeight: '600', color: c.text },
  summary: { ...type.small, color: c.muted },
  body: { paddingHorizontal: space.lg, paddingTop: space.xs, paddingBottom: space.lg, gap: space.lg },
});

/** A part of the page that opens when its heading is pressed. `summary` is the gist, shown while it's closed. */
export function Section({ icon, title, summary, startOpen = false, children }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const [toggled, setToggled] = useState(null);
  const [seen, setSeen] = useState(false);
  const open = toggled ?? startOpen;
  return (
    <View>
      <View role="heading" aria-level={3}>
        <Pressable
          role="button"
          aria-expanded={open}
          onPress={() => {
            setSeen(true);
            setToggled(!open);
          }}
          style={(p) => [s.head, (p.pressed || p.hovered) && s.pressed]}
        >
          <Icon name={icon} size={22} color={c.muted} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.title}>{title}</Text>
            {summary && !open ? (
              <Text style={s.summary} numberOfLines={1}>
                {summary}
              </Text>
            ) : null}
          </View>
          <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={c.muted} />
        </Pressable>
      </View>
      {/* Once opened it stays, hidden, so anything typed in it survives closing. */}
      {open || seen ? <View style={[s.body, !open && { display: 'none' }]}>{children}</View> : null}
    </View>
  );
}
