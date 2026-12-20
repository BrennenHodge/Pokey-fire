// What stands in for a Pro feature for someone who doesn't have Pro: one line about it, and the way to the upgrade page.
import React from 'react';
import { Text, View } from 'react-native';
import { useNav } from '../nav';
import { space, type, useTheme } from '../theme';
import { Button, Icon } from '../ui';

/** `feature` is a key from pro.js. */
export function ProLock({ feature, text }) {
  const { c } = useTheme();
  const { open } = useNav();
  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
        <Icon name="lock-closed-outline" size={20} color={c.muted} style={{ marginTop: 1 }} />
        <Text style={{ ...type.small, color: c.text, flex: 1 }}>{text}</Text>
      </View>
      <Button secondary label="See Pro" onPress={() => open('pro', { feature })} />
    </View>
  );
}
