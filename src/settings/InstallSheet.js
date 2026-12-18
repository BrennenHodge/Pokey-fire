import * as Clipboard from 'expo-clipboard';
import React from 'react';
import { Text } from 'react-native';
import { useBackup, useItems } from '../store';
import { type, useTheme } from '../theme';
import { Button, Sheet, useToast } from '../ui';
import { Steps } from './parts';

const SAFARI = ['Tap the Share button in your browser’s toolbar.', 'Choose Add to Home Screen, then Add.', 'Open Poke Fire from your Home Screen.'];
const IN_APP = ['Open this page’s menu and choose Open in Safari.', ...SAFARI.slice(0, 2)];

/** How to install on an iPhone or iPad, where only the browser's own menu can. */
export default function InstallSheet({ inApp, onClose }) {
  const { c } = useTheme();
  const toast = useToast();
  const items = useItems();
  const { code } = useBackup();

  async function copy() {
    const copied = await Clipboard.setStringAsync(code).catch(() => false);
    toast(copied ? 'Recovery code copied' : 'That couldn’t be copied. Find the code in Settings, Backup.', copied ? undefined : { tone: 'bad' });
  }

  return (
    <Sheet title="Install Poke Fire" onClose={onClose}>
      <Steps steps={inApp ? IN_APP : SAFARI} />
      {items.length && code ? (
        <>
          <Text style={{ ...type.body, color: c.muted }}>On iPhone, the installed app starts out empty. To bring your cards, copy your recovery code now and paste it in the app under Settings, Backup.</Text>
          <Button secondary icon="copy-outline" label="Copy recovery code" onPress={copy} />
        </>
      ) : null}
    </Sheet>
  );
}
