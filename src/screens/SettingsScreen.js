import Constants from 'expo-constants';
import React, { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Avatar } from '../account/Avatar';
import { whoIs } from '../account/info';
import { useBilling } from '../billing';
import { cardCount } from '../collection';
import { useNav } from '../nav';
import { plural } from '../portfolio';
import { useShare } from '../portfolio/shareLink';
import AlertListSheet from '../settings/AlertListSheet';
import { backupLine } from '../settings/backupInfo';
import { goPrivate } from '../settings/goPrivate';
import Help from '../settings/Help';
import { useImportJob } from '../settings/importJob';
import NameSheet from '../settings/NameSheet';
import { Field, Group, toneColor, useNow } from '../settings/parts';
import { collection, useAccount, useAlerts, useBackup, useItems, useRemoved, useSetting } from '../store';
import { relativeDate, space, type, useTheme } from '../theme';
import { confirm, Icon, Row, Screen, ScreenTitle, Segmented, Spinner, ToggleRow, useToast } from '../ui';

const THEMES = [
  { key: 'system', label: 'System' },
  { key: 'light', label: 'Light' },
  { key: 'dark', label: 'Dark' },
];
const LANGUAGES = [
  { key: 'en', label: 'English' },
  { key: 'ja', label: 'Japanese' },
];
const FINISHES = [
  { key: 'auto', label: 'Ask' },
  { key: 'normal', label: 'Normal' },
  { key: 'holofoil', label: 'Holo' },
  { key: 'reverse-holofoil', label: 'Reverse' },
];

export default function SettingsScreen({ active }) {
  const { open } = useNav();
  const [sheet, setSheet] = useState(null);
  const [theme, setTheme] = useSetting('theme');
  useImportNotice();

  return (
    <Screen maxWidth={640} style={{ gap: space.xl }}>
      <ScreenTitle title="Settings" />
      <Account />
      <Pro />
      <Cards active={active} onAlerts={() => setSheet('alerts')} />
      <Group title="Appearance" plain>
        <Segmented label="Appearance" options={THEMES} value={theme} onChange={setTheme} />
      </Group>
      <Scanning />
      <Sharing onName={() => setSheet('name')} />
      <Help />
      <Group title="About">
        <Prices />
        <Row icon="shield-checkmark-outline" title="Privacy policy" onPress={() => open('legal', { page: 'privacy' })} />
        <Row icon="document-text-outline" title="Terms" onPress={() => open('legal', { page: 'terms' })} />
        <Row icon="information-circle-outline" title="About Poke Fire" onPress={() => open('legal', { page: 'about' })} />
      </Group>
      <RemoveAll />
      <Version />
      {sheet === 'alerts' ? <AlertListSheet onClose={() => setSheet(null)} /> : null}
      {sheet === 'name' ? <NameSheet onClose={() => setSheet(null)} /> : null}
    </Screen>
  );
}

function Account() {
  const { c } = useTheme();
  const { open } = useNav();
  const user = useAccount();
  if (!user) {
    return (
      <Group>
        <Row icon="person-circle-outline" title="Sign in" sub="See your cards on any phone or computer" onPress={() => open('account')} />
      </Group>
    );
  }
  return (
    <Group>
      <Row
        title={whoIs(user)}
        sub={user.username ? user.email : 'Choose a username'}
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <Avatar user={user} size={36} />
            <Icon name="chevron-forward" size={18} color={c.muted} />
          </View>
        }
        onPress={() => open('account')}
      />
    </Group>
  );
}

/** Only where Pro is on sale. */
function Pro() {
  const { open } = useNav();
  const { on, pro, expires, renews } = useBilling();
  if (!on) return null;
  const date = relativeDate(expires);
  const sub = !pro ? 'Price history, alerts, grading and more' : !expires ? 'Yours for good' : `${renews ? 'Renews' : 'Ends'} ${date}`;
  return (
    <Group>
      <Row icon="sparkles-outline" title="Poke Fire Pro" sub={sub} right={pro ? 'On' : undefined} onPress={() => open('pro')} />
    </Group>
  );
}

function Cards({ active, onAlerts }) {
  const { c } = useTheme();
  const { open } = useNav();
  const items = useItems();
  const removed = useRemoved();
  const alertCount = useAlerts().length;
  const backup = useBackup();
  const job = useImportJob();
  const now = useNow(active);
  const line = backupLine(backup, cardCount(items), now);
  const alert = line.tone === 'bad' || line.tone === 'warn';
  return (
    <Group title="Your cards">
      <Row
        icon="cloud-upload-outline"
        title="Backup"
        sub={line.text}
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            {alert ? <Icon name="alert-circle" size={20} color={toneColor(c, line.tone)} /> : null}
            <Icon name="chevron-forward" size={18} color={c.muted} />
          </View>
        }
        onPress={() => open('backup')}
      />
      <Row icon="swap-vertical-outline" title="Import and export" sub={job.state === 'running' ? `Importing: ${job.done} of ${plural(job.total, 'row')}` : undefined} onPress={() => open('import')} />
      <Row icon="notifications-outline" title="Price alerts" right={alertCount ? String(alertCount) : undefined} onPress={onAlerts} />
      <Row icon="time-outline" title="Recently removed" right={removed.length ? String(removed.length) : undefined} onPress={() => open('removed')} />
    </Group>
  );
}

function Scanning() {
  const { open } = useNav();
  const [scan, setScan] = useSetting('scan');
  const change = (patch) => setScan((now) => ({ ...now, ...patch }));
  return (
    <Group title="Scanning">
      <Field label="Card language">
        <Segmented label="Card language" options={LANGUAGES} value={scan.lang} onChange={(lang) => change({ lang })} />
      </Field>
      <Field label="Version" help="Scanning a pile that’s all one version? Choose it here to skip the question.">
        <Segmented label="Version" options={FINISHES} value={scan.finish} onChange={(finish) => change({ finish })} />
      </Field>
      <ToggleRow title="Hands-free" sub="Every card in view is scanned by itself" value={scan.autoCapture ?? true} onChange={(autoCapture) => change({ autoCapture })} />
      <ToggleRow title="Add to my collection" sub="Off: just looks cards up" value={scan.autoAdd ?? true} onChange={(autoAdd) => change({ autoAdd })} />
      <Row icon="help-circle-outline" title="How it works" onPress={() => open('intro')} />
    </Group>
  );
}

function Sharing({ onName }) {
  const { open } = useNav();
  const toast = useToast();
  const [name] = useSetting('name');
  const [priv, setPriv] = useSetting('priv');
  const [share] = useShare();
  const [busy, setBusy] = useState(false);

  async function change(on) {
    if (!on) {
      setPriv(false);
      return;
    }
    setBusy(true);
    try {
      if (await goPrivate()) toast('Your shared link is off');
    } catch (e) {
      toast(e.message, { tone: 'bad', action: { label: 'Try again', onPress: () => change(true) } });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Group title="Sharing and privacy">
      <Row icon="person-outline" title="Your name for sharing" sub={name || 'Not set'} onPress={onName} />
      {/* A link made on another device can turn up here after this one was made private. */}
      {share && !priv ? <Row icon="link-outline" title="Shared link" right="On" onPress={() => open('share')} /> : null}
      {share && priv && !busy ? <Row icon="link-outline" title="Turn off shared link" sub="Made on another device, and still on" onPress={() => change(true)} right={<></>} /> : null}
      <ToggleRow
        icon="lock-closed-outline"
        title="Keep my collection private"
        sub={busy ? 'Turning off your shared link' : 'Turns off sharing and your link'}
        value={priv}
        onChange={change}
        busy={busy}
      />
    </Group>
  );
}

function Prices() {
  const { open } = useNav();
  const [lastRefresh] = useSetting('lastRefresh');
  return <Row icon="pricetag-outline" title="About prices" sub={lastRefresh ? `Last checked ${relativeDate(lastRefresh)}` : undefined} onPress={() => open('legal', { page: 'prices' })} />;
}

function RemoveAll() {
  const { open } = useNav();
  const toast = useToast();
  const items = useItems();
  const { state } = useBackup();
  const [share] = useShare();
  const [busy, setBusy] = useState(false);
  if (!items.length) return null;
  const count = cardCount(items);

  async function remove() {
    const message = [
      `They move to Recently removed, where you can bring them back for 30 days.${state === 'off' ? '' : ' They also come off your backup.'}`,
      share ? 'Your shared link keeps showing them until you turn it off.' : '',
    ];
    const yes = await confirm({ title: count === 1 ? 'Remove your only card?' : `Remove all ${count.toLocaleString('en-US')} cards?`, message: message.filter(Boolean).join(' '), confirmLabel: 'Remove', danger: true });
    if (!yes) return;
    setBusy(true);
    try {
      const { undo } = await collection.clearAll();
      const failed = () => toast('That couldn’t be undone.', { tone: 'bad', action: { label: 'Recently removed', onPress: () => open('removed') } });
      toast(`${plural(count, 'card')} removed`, { action: { label: 'Undo', onPress: () => undo().catch(failed) } });
    } catch (e) {
      toast(e.message, { tone: 'bad' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Group>
      <Row danger icon="trash-outline" title="Remove all cards" onPress={busy ? undefined : remove} right={busy ? <Spinner label="Removing" /> : <></>} />
    </Group>
  );
}

function Version() {
  const { c } = useTheme();
  return (
    <Text style={{ ...type.small, color: c.muted, textAlign: 'center' }}>
      Poke Fire {Constants.expoConfig?.version}
      {'\n'}Not affiliated with Pokémon or Nintendo
    </Text>
  );
}

/** An import goes on while its page is closed. This says when it's done. */
function useImportNotice() {
  const toast = useToast();
  const { open, stack } = useNav();
  const { state, added } = useImportJob();
  const watching = stack.some((e) => e.name === 'import');
  const told = useRef(state);
  useEffect(() => {
    const changed = told.current !== state;
    told.current = state;
    if (!changed || watching) return;
    const view = { action: { label: 'View', onPress: () => open('import') } };
    if (state === 'done') toast(`Import finished: ${plural(added, 'card')} added`, view);
    if (state === 'failed') toast('The import didn’t finish.', { tone: 'bad', ...view });
  }, [state, added, watching, open, toast]);
}
