import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { cardCount } from '../collection';
import { useNav } from '../nav';
import { plural } from '../portfolio';
import { turnOffLink } from '../portfolio/shareLink';
import { backupLine } from '../settings/backupInfo';
import { Group, useNow } from '../settings/parts';
import { account, useBackup, useItems } from '../store';
import { space, type, useTheme } from '../theme';
import { confirm, Row, Spinner, useToast } from '../ui';
import { Avatar } from './Avatar';

export default function Profile({ user, onRename, onGone }) {
  const { c } = useTheme();
  const { open } = useNav();
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const line = backupLine(useBackup(), cardCount(useItems()), useNow());

  async function run(name, task) {
    setBusy(name);
    try {
      await task();
    } catch (e) {
      toast(e.message, { tone: 'bad' });
    } finally {
      setBusy(null);
    }
  }

  async function signOut() {
    const yes = await confirm({ title: 'Sign out?', message: 'Your cards come off this device. They’re safe in your account, and come back when you sign in.', confirmLabel: 'Sign out' });
    if (!yes) return;
    await run('out', async () => {
      try {
        await account.signOut();
      } catch (e) {
        if (e.code !== 'unsaved') throw e;
        const anyway = await confirm({ title: `${plural(e.count, 'card')} would be lost`, message: 'They aren’t backed up to your account yet. Check your connection and that backup is on, then try again.', confirmLabel: 'Sign out anyway', danger: true });
        if (!anyway) return;
        await account.signOut({ force: true });
      }
      toast('Signed out');
      onGone();
    });
  }

  async function remove() {
    const yes = await confirm({ title: 'Delete your account?', message: 'This can’t be undone. Your account, username, backup and shared link are deleted. The cards on this device stay.', confirmLabel: 'Delete', danger: true });
    if (!yes) return;
    await run('delete', async () => {
      await turnOffLink();
      await account.remove();
      toast('Account deleted');
      onGone();
    });
  }

  const right = (name) => (busy === name ? <Spinner /> : <></>);
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingVertical: space.sm }}>
        <Avatar user={user} size={64} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text role="heading" aria-level={2} numberOfLines={1} style={{ ...type.title, fontSize: 24, lineHeight: 30, color: c.text }}>
            {user.username}
          </Text>
          <Text numberOfLines={1} style={{ ...type.body, color: c.muted }}>
            {user.email}
          </Text>
        </View>
      </View>
      <Group>
        <Row icon="person-outline" title="Change username" onPress={onRename} />
        <Row icon="cloud-upload-outline" title="Backup" sub={line.text} onPress={() => open('backup')} />
      </Group>
      <Group>
        <Row icon="log-out-outline" title="Sign out" onPress={busy ? undefined : signOut} right={right('out')} />
        <Row danger icon="trash-outline" title="Delete account" onPress={busy ? undefined : remove} right={right('delete')} />
      </Group>
    </>
  );
}
