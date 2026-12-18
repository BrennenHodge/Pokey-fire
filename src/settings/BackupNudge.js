// A note for the top of the Collection tab, until the owner has a way back to their cards, such as an account.
import React from 'react';
import { Text, View } from 'react-native';
import { cardCount } from '../collection';
import { useInstallWay } from '../installHelp';
import { useNav } from '../nav';
import { useAccount, useBackup, useItems, useSetting } from '../store';
import { space, type, useTheme } from '../theme';
import { Button, Icon, IconButton, Panel } from '../ui';
import { nudgeDue } from './backupInfo';

export default function BackupNudge() {
  const { c } = useTheme();
  const { open } = useNav();
  const cards = cardCount(useItems());
  const user = useAccount();
  const { state, code, lastSyncAt, passkey } = useBackup();
  const [seen, setSeen] = useSetting('seenBackupNote');
  // Safari deletes what a site has saved when it isn't opened for a week, unless it's on the Home Screen.
  const safari = useInstallWay() === 'ios';
  const backedUp = code && lastSyncAt && state !== 'off' && state !== 'error';
  if (user || passkey || !backedUp || !nudgeDue(seen, cards)) return null;

  return (
    <Panel>
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <Icon name="cloud-done-outline" size={24} color={c.good} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ ...type.label, fontSize: 16, lineHeight: 24, color: c.text }}>Keep your cards safe</Text>
          <Text style={{ ...type.small, color: c.muted }}>{safari ? 'Safari can delete them from this phone if you don’t visit for a week. Sign in so you can get them back, and add Poke Fire to your Home Screen: tap Share, then Add to Home Screen.' : 'Sign in so you can get them back on any phone or computer.'}</Text>
        </View>
        <IconButton icon="close" label="Dismiss" color={c.muted} onPress={() => setSeen(cards)} style={{ margin: -10 }} />
      </View>
      <Button secondary label="Sign in" onPress={() => open('account')} />
    </Panel>
  );
}
