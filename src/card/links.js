// Links out to shops: real links on the web (long-press, open in a new tab), the browser in the apps.
import React, { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, Text } from 'react-native';
import { api } from '../api';
import { radius, space, type, useTheme } from '../theme';
import { Icon } from '../ui';

const NONE = { tcgplayer: null, ebay: null };
let known = null;
let asking = null;

/** Partner codes for shop links, { tcgplayer, ebay }. Plain links until (or unless) the server says otherwise. */
export function useAffiliate() {
  const [affiliate, setAffiliate] = useState(known || NONE);
  useEffect(() => {
    if (known) return undefined;
    let live = true;
    asking ||= api
      .config()
      .then((config) => {
        known = { ...NONE, ...config.affiliate };
        return known;
      })
      .catch(() => {
        asking = null;
        return NONE;
      });
    asking.then((a) => live && setAffiliate(a));
    return () => {
      live = false;
    };
  }, []);
  return affiliate;
}

/** `plain` leaves out the icon, for a row of several. */
export function LinkButton({ href, label, name = label, plain, style }) {
  const { c } = useTheme();
  const link = Platform.OS === 'web' ? { href, hrefAttrs: { target: '_blank', rel: 'noopener' } } : { onPress: () => Linking.openURL(href).catch(() => {}) };
  return (
    <Pressable
      role="link"
      aria-label={`${name} (opens another site)`}
      {...link}
      style={(p) => [
        { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.md, backgroundColor: p.pressed || p.hovered ? c.softPressed : c.soft },
        style,
      ]}
    >
      <Text style={{ ...type.small, fontWeight: '600', color: c.text, flexShrink: 1, textAlign: 'center' }}>{label}</Text>
      {plain ? null : <Icon name="open-outline" size={16} color={c.muted} />}
    </Pressable>
  );
}
