// Share your collection: a link anyone can open and, in the browser, a picture to post.
import React, { useEffect, useMemo, useState } from 'react';
import { Image, Linking, Platform, Share, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { portfolioUrl, SITE_URL } from '../api';
import { plural, portfolioStats, SHARE_LIMIT } from '../portfolio';
import { useItems, useSetting } from '../store';
import { money, radius, relativeDate, space, type, useTheme } from '../theme';
import { Button, confirm, EmptyState, FullScreen, Icon, IconButton, Panel, Row, Skeleton, Spinner, TextField, useStyles, useToast } from '../ui';
import { posterBlob, posterDataUrl, posterSupported } from './poster';
import { turnOffLink, useShare } from './shareLink';
import { publish, unpublish } from './sharing';

const web = Platform.OS === 'web';
const canSend = !web || typeof navigator.share === 'function';
const HOST = SITE_URL.replace(/^https?:\/\//, '');
const NAME_MAX = 30;
const POSTER_WIDTH = 248;
const POSTER_HEIGHT = Math.round((POSTER_WIDTH * 1350) / 1080);
const FILE_NAME = 'my-pokemon-cards.jpg';

const styles = (c) => ({
  poster: { alignSelf: 'center', width: POSTER_WIDTH, height: POSTER_HEIGHT, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: c.soft, boxShadow: c.lift },
  muted: { ...type.small, color: c.muted },
  note: { ...type.small, color: c.muted, textAlign: 'center' },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingLeft: space.lg, paddingRight: space.xs, minHeight: 56 },
  link: { ...type.body, fontWeight: '500', color: c.text, flex: 1 },
  problem: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  problemText: { ...type.small, color: c.text, flex: 1 },
});

/** The picture to post, drawn again when the cards or the name change. */
function usePoster(stats, name, on) {
  const [poster, setPoster] = useState(null);
  useEffect(() => {
    if (!on) return undefined;
    let live = true;
    let url = null;
    posterBlob({ name, stats, format: 'tall', host: HOST }).then(
      (blob) => {
        if (!live || !blob) return;
        url = URL.createObjectURL(blob);
        setPoster({ blob, url });
      },
      () => {},
    );
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [stats, name, on]);
  return poster;
}

export default function ShareSheet({ onClose }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const toast = useToast();
  const items = useItems();
  const [name, setName] = useSetting('name');
  const [priv, setPriv] = useSetting('priv');
  const [share, setShare] = useShare();
  const stats = useMemo(() => portfolioStats(items), [items]);
  const [typed, setTyped] = useState(name);
  const [busy, setBusy] = useState(null);
  const [problem, setProblem] = useState(null); // { what, message }
  const poster = usePoster(stats, name, posterSupported && !priv && items.length > 0);

  const url = share ? portfolioUrl(share.id) : null;
  const named = typed.trim();
  const changed = share && (Math.abs(share.total - stats.total) >= 0.01 || share.cards !== stats.cards);
  const renamed = share && share.name !== undefined && share.name !== named;

  async function attempt(what, task) {
    setBusy(what);
    setProblem(null);
    try {
      await task();
    } catch (e) {
      setProblem({ what, message: e.message });
    }
    setBusy(null);
  }

  const save = () =>
    attempt('save', async () => {
      const preview = posterSupported ? await posterDataUrl({ name: named, stats, format: 'wide', host: HOST }).catch(() => null) : null;
      const saved = await publish({ name: named, items, stats, poster: preview, share });
      if (!(await setShare({ ...saved, name: named }))) {
        // A link this device can't remember could never be turned off.
        if (!share) await unpublish(saved).catch(() => {});
        throw new Error('This device couldn’t save your link. Free up some space and try again.');
      }
      toast(share ? 'Your page is up to date' : 'Your link is ready');
    });

  const stop = () =>
    attempt('stop', async () => {
      await turnOffLink();
      toast('Your link is off');
    });

  // Anyone who was sent it would have to be sent a new one, so it isn't done by accident.
  async function askToStop() {
    if (await confirm({ title: 'Turn off your link?', message: 'It stops working for everyone who has it, and can’t be turned back on. A new link will be a different one.', confirmLabel: 'Turn off', danger: true })) stop();
  }

  const copy = () =>
    attempt('copy', async () => {
      await Clipboard.setStringAsync(url).catch(() => {
        throw new Error('The link couldn’t be copied.');
      });
      toast('Link copied');
    });

  async function send() {
    const text = `My Pokémon cards: ${plural(stats.cards, 'card')} worth ${money(stats.total)}`;
    try {
      if (!web) return void (await Share.share({ message: `${text} ${url}` }));
      await navigator.share({ title: 'My Pokémon cards', text, url });
    } catch (e) {
      // Closing the share menu is not an error.
      if (e?.name !== 'AbortError') copy();
    }
  }

  async function sendPicture() {
    const file = new File([poster.blob], FILE_NAME, { type: 'image/jpeg' });
    // Phones can hand the picture straight to another app or to Photos; elsewhere it downloads.
    if (navigator.maxTouchPoints > 0 && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return;
      } catch (e) {
        if (e?.name === 'AbortError') return;
      }
    }
    const a = document.createElement('a');
    a.href = poster.url;
    a.download = FILE_NAME;
    a.click();
  }

  function keepName() {
    setTyped(named);
    setName(named);
  }

  if (priv) {
    return (
      <FullScreen title="Share" onClose={onClose} maxWidth={560}>
        <EmptyState icon="lock-closed-outline" title="Your collection is private" text="To share it, stop keeping it private." action={<Button label="Stop keeping it private" onPress={() => setPriv(false)} />} />
      </FullScreen>
    );
  }
  if (!items.length && !share) {
    return (
      <FullScreen title="Share" onClose={onClose} maxWidth={560}>
        <EmptyState icon="albums-outline" title="Nothing to share yet" text="Add a card first." />
      </FullScreen>
    );
  }

  const footer = !share ? (
    <>
      <Button icon="link-outline" label="Create my link" loading={busy === 'save'} onPress={save} />
      <Text style={s.note}>Anyone with the link can see your cards and prices.</Text>
    </>
  ) : canSend ? (
    <Button icon="share-outline" label="Share my link" onPress={send} />
  ) : (
    <Button icon="copy-outline" label="Copy my link" onPress={copy} />
  );

  return (
    <FullScreen title="Share your collection" onClose={onClose} maxWidth={560} footer={footer}>
      {posterSupported && items.length ? (
        <View style={s.poster}>
          {poster ? <Image source={{ uri: poster.url }} style={{ width: POSTER_WIDTH, height: POSTER_HEIGHT }} aria-label={`A picture of your best cards, worth ${money(stats.total)} in total`} /> : <Skeleton height={POSTER_HEIGHT} radius={0} />}
        </View>
      ) : null}

      {problem ? (
        <Panel>
          <View style={s.problem} role="alert">
            <Icon name="alert-circle" size={20} color={c.bad} />
            <Text style={s.problemText}>{problem.message}</Text>
          </View>
          <Button secondary label="Try again" onPress={{ save, stop, copy }[problem.what]} />
        </Panel>
      ) : null}

      {share ? (
        <Panel flush>
          <View style={s.linkRow}>
            <Text style={s.link} selectable numberOfLines={1} aria-label="Link to your page">
              {url.replace(/^https?:\/\//, '')}
            </Text>
            <IconButton icon="copy-outline" label="Copy link" onPress={copy} />
          </View>
          {changed || renamed ? (
            <Row
              icon="refresh"
              title="Update the page"
              sub={changed ? `It shows ${plural(share.cards, 'card')}, ${money(share.total)}` : 'It shows your old name'}
              onPress={busy ? undefined : save}
              right={busy === 'save' ? <Spinner label="Updating" /> : undefined}
            />
          ) : (
            <Row icon="checkmark" title="The page is up to date" sub={`Shared ${relativeDate(share.at)}`} />
          )}
        </Panel>
      ) : null}

      {items.length ? (
        <TextField label="Display name (optional)" placeholder="Shown on the page and picture" value={typed} onChangeText={setTyped} onBlur={keepName} onSubmitEditing={keepName} maxLength={NAME_MAX} autoCapitalize="words" autoComplete="off" enterKeyHint="done" />
      ) : null}
      {items.length > SHARE_LIMIT ? <Text style={s.muted}>The page shows your {SHARE_LIMIT.toLocaleString('en-US')} most valuable cards.</Text> : null}

      {share || poster ? (
        <Panel flush>
          {posterSupported && items.length ? <Row icon="image-outline" title="Save the picture" onPress={poster ? sendPicture : undefined} /> : null}
          {share ? <Row icon="open-outline" title="See the page" onPress={() => Linking.openURL(url)} /> : null}
          {share ? <Row icon="eye-off-outline" title="Turn off my link" danger onPress={busy ? undefined : askToStop} right={busy === 'stop' ? <Spinner label="Turning it off" /> : undefined} /> : null}
        </Panel>
      ) : null}
    </FullScreen>
  );
}
