// The way to the account, beside the logo.
import React from 'react';
import { Pressable, Text } from 'react-native';
import { useNav } from '../nav';
import { useAccount, useStoreStatus } from '../store';
import { radius, space, type } from '../theme';
import { useStyles } from '../ui';
import { Avatar } from './Avatar';
import { whoIs } from './info';

const styles = (c) => ({
  // The button is 44 px tall to a finger; what shows is smaller, so it fits the bar.
  target: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.md, borderRadius: radius.pill },
  row: { paddingHorizontal: space.sm, borderRadius: radius.md },
  pressed: { opacity: 0.7 },
  pill: { ...type.small, fontWeight: '600', color: c.text, paddingVertical: 6, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: c.soft, overflow: 'hidden' },
  name: { ...type.label, color: c.text, flexShrink: 1 },
});

/** `wide` has room for the name. */
export function AccountButton({ wide }) {
  const s = useStyles(styles);
  const { open } = useNav();
  const { ready } = useStoreStatus();
  const user = useAccount();
  if (!ready) return null;
  return (
    <Pressable role="button" aria-label={user ? `Account: ${whoIs(user)}` : 'Sign in'} onPress={() => open('account')} style={(p) => [s.target, !wide && { minWidth: 44 }, wide && user && s.row, (p.pressed || p.hovered) && s.pressed]}>
      {user ? <Avatar user={user} /> : <Text style={s.pill}>Sign in</Text>}
      {user && wide ? (
        <Text numberOfLines={1} style={s.name}>
          {whoIs(user)}
        </Text>
      ) : null}
    </Pressable>
  );
}
