import * as Clipboard from 'expo-clipboard';
import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { cardCount } from '../collection';
import { useNav } from '../nav';
import { backup, useAccount, useBackup, useItems, useSetting } from '../store';
import { radius, space, type, useTheme } from '../theme';
import { Button, confirm, FullScreen, Icon, IconButton, Panel, Row, saveFile, Spinner, useStyles, useToast } from '../ui';
import { backupStatus, codeFile, codeRows } from './backupInfo';
import { Group, Question, Steps, toneColor, useNow } from './parts';
import RestoreSheet from './RestoreSheet';
import { mono } from './mono';

const MOVE = ['Here, sign in at the top of Settings.', 'On the other phone, open Poke Fire and sign in the same way.'];
const MOVE_SIGNED_IN = ['On the other phone, open Poke Fire.', 'Sign in the same way you did here.'];

// The backup on the server is gone for good, so trying again won't help.
const GONE = ['unknown-vault', 'wrong-token'];

const styles = (c) => ({
  badge: { width: 48, height: 48, borderRadius: radius.pill, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' },
  heading: { ...type.heading, color: c.text },
  muted: { ...type.small, color: c.muted },
  code: { gap: space.sm, padding: space.lg, borderRadius: radius.md, backgroundColor: c.bg },
  codeRow: { flexDirection: 'row' },
  codeText: { ...mono, flex: 1, fontSize: 18, lineHeight: 26, color: c.text, textAlign: 'center' },
});

export default function BackupOverlay({ onClose, showCode = false, restore = false }) {
  const state = useBackup();
  const user = useAccount();
  const [restoring, setRestoring] = useState(restore);
  const off = state.state === 'off';
  return (
    <FullScreen title="Backup" onClose={onClose} maxWidth={560}>
      <Status backup={state} />
      {state.code ? <RecoveryCode code={state.code} open={showCode} /> : null}
      <Group title="Move or restore">
        <Row icon="download-outline" title="Restore on this phone" sub="Bring your cards back from a backup" onPress={() => setRestoring(true)} />
        {state.code ? (
          <Question icon="phone-portrait-outline" title="Use on another phone">
            <Steps steps={user ? MOVE_SIGNED_IN : MOVE} />
          </Question>
        ) : null}
        {state.code && state.passkeySupported && !off ? <Passkey added={state.passkey} /> : null}
      </Group>
      <Manage backup={state} />
      {restoring ? <RestoreSheet onClose={() => setRestoring(false)} /> : null}
    </FullScreen>
  );
}

/** Runs something that can fail, once at a time. Returns [busy, run]. */
function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function run(action) {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      // Closing the passkey window isn't a problem.
      if (e.code !== 'cancelled') toast(e.message, { tone: 'bad' });
    } finally {
      setBusy(false);
    }
  }
  return [busy, run];
}

function Status({ backup: state }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const toast = useToast();
  const cards = cardCount(useItems());
  const now = useNow();
  const [busy, run] = useAction();
  const { title, detail, icon, tone } = backupStatus(state, cards, now);

  const backUp = () =>
    run(async () => {
      try {
        await backup.syncNow();
      } catch (e) {
        // The panel itself says what else went wrong.
        if (!GONE.includes(e.code)) return;
        const again = await confirm({ title: 'Start a new backup?', message: 'The old backup was deleted, perhaps from another device. Your cards here are safe. You’ll get a new recovery code.', confirmLabel: 'Start' });
        if (again) await backup.turnOn();
      }
    });
  const turnOn = () =>
    run(async () => {
      await backup.turnOn();
      toast('Backup is on');
    });

  const button =
    state.state === 'off' ? (
      <Button label="Turn on backup" loading={busy} onPress={turnOn} />
    ) : cards || state.lastSyncAt ? (
      <Button secondary label={state.state === 'error' ? 'Try again' : 'Back up now'} loading={busy || state.state === 'syncing'} onPress={backUp} />
    ) : null;

  return (
    <Panel>
      <View role="status" aria-live="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <View style={s.badge}>
          <Icon name={icon} size={26} color={toneColor(c, tone)} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text role="heading" aria-level={2} style={s.heading}>
            {title}
          </Text>
          <Text style={s.muted}>{detail}</Text>
        </View>
      </View>
      {button}
    </Panel>
  );
}

function RecoveryCode({ code, open }) {
  const s = useStyles(styles);
  const toast = useToast();
  const [shown, setShown] = useState(open);
  const [, setSeen] = useSetting('seenBackupNote');

  async function copy() {
    try {
      if (!(await Clipboard.setStringAsync(code))) throw new Error();
      setSeen(true);
      toast('Recovery code copied');
    } catch {
      toast('That couldn’t be copied. Save it as a file instead.', { tone: 'bad' });
    }
  }

  async function save() {
    try {
      await saveFile('poke-fire-recovery-code.txt', codeFile(code), 'text/plain');
      setSeen(true);
    } catch {
      toast('The file couldn’t be saved. Copy the code instead.', { tone: 'bad' });
    }
  }

  return (
    <Panel>
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text role="heading" aria-level={2} style={s.heading}>
            Recovery code
          </Text>
          <Text style={s.muted}>Anyone with this code can open your collection.</Text>
        </View>
        {shown ? <IconButton icon="eye-off-outline" label="Hide recovery code" onPress={() => setShown(false)} style={{ margin: -6 }} /> : null}
      </View>
      {shown ? (
        <>
          <View role="img" aria-label={`Recovery code: ${code}`} style={s.code}>
            {codeRows(code).map((groups) => (
              <View key={groups[0]} style={s.codeRow}>
                {[0, 1, 2, 3].map((i) => (
                  <Text key={i} selectable style={s.codeText}>
                    {groups[i] ?? ''}
                  </Text>
                ))}
              </View>
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button secondary icon="copy-outline" label="Copy" onPress={copy} style={{ flex: 1 }} />
            <Button secondary icon="document-outline" label="Save as file" onPress={save} style={{ flex: 1.3 }} />
          </View>
        </>
      ) : (
        <Button secondary icon="eye-outline" label="Show recovery code" onPress={() => setShown(true)} />
      )}
    </Panel>
  );
}

function Passkey({ added }) {
  const { c } = useTheme();
  const toast = useToast();
  const [busy, run] = useAction();
  if (added) return <Row icon="finger-print-outline" title="Passkey added" sub="Use it instead of the code" right={<Icon name="checkmark" size={20} color={c.good} />} />;
  const add = () =>
    run(async () => {
      await backup.savePasskey();
      toast('Passkey added');
    });
  return <Row icon="finger-print-outline" title="Add a passkey" sub="Use your face, fingerprint or PIN" onPress={busy ? undefined : add} right={busy ? <Spinner /> : undefined} />;
}

function Manage({ backup: state }) {
  const { open } = useNav();
  const toast = useToast();
  const [busy, run] = useAction();
  const on = state.state !== 'off';
  // Nothing has been backed up, so there's nothing to turn off or delete.
  if (!state.code && state.state === 'starting') return null;

  async function turnOff() {
    const yes = await confirm({ title: 'Turn off backup?', message: 'New cards will only be saved on this device. The backup you have so far stays until you delete it.', confirmLabel: 'Turn off' });
    if (yes) await run(() => backup.turnOff());
  }

  async function remove() {
    const yes = await confirm({ title: 'Delete the backup?', message: 'This can’t be undone. Your recovery code and passkeys stop working everywhere. The cards on this device stay.', confirmLabel: 'Delete', danger: true });
    if (!yes) return;
    await run(async () => {
      await backup.deleteCloud();
      toast('Backup deleted', { action: { label: 'Export my cards', onPress: () => open('import') } });
    });
  }

  if (!on && !state.code) return null;
  const right = busy ? <Spinner /> : <></>;
  return (
    <Group>
      {on ? <Row icon="cloud-offline-outline" title="Turn off backup" onPress={busy ? undefined : turnOff} right={right} /> : null}
      {state.code ? <Row danger icon="trash-outline" title="Delete the backup" onPress={busy ? undefined : remove} right={right} /> : null}
    </Group>
  );
}
