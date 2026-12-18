import * as Clipboard from 'expo-clipboard';
import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { cardCount } from '../collection';
import { useNav } from '../nav';
import { backup, useBackup, useItems } from '../store';
import { radius, space, type, useTheme } from '../theme';
import { Button, Icon, Sheet, TextField } from '../ui';
import { findCode, readCode, restored } from './backupInfo';
import { mono } from './mono';
import { pickFile } from './pickFile';

/** Opens a backup on this device, with its recovery code or a passkey. */
export default function RestoreSheet({ onClose }) {
  const cards = cardCount(useItems());
  const { code: ownCode, passkeySupported } = useBackup();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const typed = readCode(text, ownCode);

  function change(next) {
    setText(findCode(next));
    setError(null);
  }

  async function run(kind, restore) {
    const before = cards;
    setBusy(kind);
    setError(null);
    try {
      const { cards: after } = await restore();
      setResult(restored(before, after));
    } catch (e) {
      if (e.code !== 'cancelled') setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function paste() {
    const copied = await Clipboard.getStringAsync().catch(() => '');
    if (copied.trim()) change(copied.trim());
    else setError('There’s nothing to paste. Copy the code first.');
  }

  async function openFile() {
    try {
      const file = await pickFile();
      if (file) change(file.text.trim().slice(0, 2000));
    } catch (e) {
      setError(e.message);
    }
  }

  if (result) return <Done result={result} onClose={onClose} />;

  const problem = error ?? (typed.state === 'bad' ? typed.message : null);
  return (
    <Sheet
      title="Restore on this phone"
      onClose={onClose}
      footer={<Button label="Restore" loading={busy === 'code'} disabled={typed.state !== 'good' || busy === 'passkey'} onPress={() => run('code', () => backup.restore(typed.code))} />}
    >
      <TextField
        label="Recovery code"
        placeholder="ABCD-EFGH-…"
        help={typed.message ?? (cards ? 'The cards already here stay.' : 'It’s in Settings, Backup on your other phone.')}
        error={problem}
        value={text}
        onChangeText={change}
        multiline
        numberOfLines={3}
        autoCapitalize="characters"
        autoComplete="off"
        autoCorrect={false}
        spellCheck={false}
        inputStyle={{ ...mono, minHeight: 88, textAlignVertical: 'top', resize: 'none' }}
      />
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Button secondary icon="clipboard-outline" label="Paste" onPress={paste} style={{ flex: 1 }} />
        <Button secondary icon="document-outline" label="Open file" onPress={openFile} style={{ flex: 1 }} />
      </View>
      {passkeySupported ? <Button secondary icon="finger-print-outline" label="Use a passkey instead" loading={busy === 'passkey'} disabled={busy === 'code'} onPress={() => run('passkey', backup.restoreWithPasskey)} /> : null}
    </Sheet>
  );
}

function Done({ result, onClose }) {
  const { c } = useTheme();
  const { setTab } = useNav();
  return (
    <Sheet title="Restore on this phone" onClose={onClose} footer={<Button label="See my cards" onPress={() => setTab('collection')} />}>
      <View role="status" style={{ alignItems: 'center', gap: space.sm, paddingVertical: space.lg }}>
        <View style={{ width: 64, height: 64, borderRadius: radius.pill, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="checkmark" size={32} color={c.good} />
        </View>
        <Text style={{ ...type.heading, fontSize: 20, color: c.text, textAlign: 'center' }}>{result.title}</Text>
        <Text style={{ ...type.body, color: c.muted, textAlign: 'center' }}>{result.text}</Text>
      </View>
    </Sheet>
  );
}
