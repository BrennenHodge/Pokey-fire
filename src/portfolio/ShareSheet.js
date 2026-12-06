// Share your portfolio: a link anyone can open, plus (in the browser) a picture to post.
import React, { useEffect, useMemo, useState } from 'react';
import { Image, Modal, Platform, ScrollView, Share, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { api, portfolioUrl, SITE_URL } from '../api';
import { cardCount, totalValue } from '../collection';
import { plural, portfolioStats, snapshotItems } from '../portfolio';
import { money, shortDate, useTheme } from '../theme';
import { Button, Panel, useStyles } from '../ui';
import { posterBlob, posterDataUrl, posterSupported } from './poster';

const web = Platform.OS === 'web';

const styles = (c) => ({
  safe: { flex: 1, backgroundColor: c.bg },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14, borderBottomWidth: 1, borderColor: c.line },
  topTitle: { color: c.text, fontWeight: '800', fontSize: 16 },
  page: { padding: 16, paddingBottom: 40, gap: 14, maxWidth: 560, width: '100%', alignSelf: 'center' },
  h2: { color: c.text, fontSize: 17, fontWeight: '800' },
  text: { color: c.text, fontSize: 15, lineHeight: 21 },
  muted: { color: c.muted, fontSize: 13, lineHeight: 19 },
  link: { color: c.text, fontSize: 14, fontWeight: '700', backgroundColor: c.bg, borderWidth: 1, borderColor: c.line, borderRadius: 10, padding: 12 },
  poster: { width: '100%', aspectRatio: 1080 / 1350, borderRadius: 14, backgroundColor: '#17110e' },
  row: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  error: { color: c.bad, fontSize: 13, lineHeight: 19 },
});

/**
 * `share` is the saved link ({ id, key, at, total, cards }) or null. `onShared(share)` and
 * `onUnshared()` store changes; `priv` is the "keep my collection private" setting.
 */
export default function ShareSheet({ name, items, share, priv, onShared, onUnshared, onClose, notify }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const stats = useMemo(() => portfolioStats(items), [items]);
  const [poster, setPoster] = useState(null);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const host = SITE_URL.replace(/^https?:\/\//, '');
  const url = share ? portfolioUrl(share.id) : null;
  const stale = share && (Math.abs(share.total - totalValue(items)) >= 0.01 || share.cards !== cardCount(items));
  const title = `${name}’s Pokémon card portfolio`;
  const message = `My Pokémon card portfolio is worth ${money(stats.total)} (${plural(stats.cards, 'card')}).`;

  useEffect(() => {
    if (!posterSupported || priv) return undefined;
    let live = true;
    let objectUrl = null;
    posterBlob({ name, stats, format: 'tall', host }).then((blob) => {
      if (!live || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setPoster({ blob, url: objectUrl });
    });
    return () => {
      live = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [name, stats, host, priv]);

  async function publish() {
    setBusy('publish');
    setError(null);
    try {
      const preview = posterSupported ? await posterDataUrl({ name, stats, format: 'wide', host }).catch(() => null) : null;
      const saved = await api.savePortfolio({ name, items: snapshotItems(items), poster: preview, share });
      onShared({ id: saved.id, key: saved.key, at: saved.updatedAt, total: stats.total, cards: stats.cards });
      notify?.(share ? 'Shared portfolio updated' : 'Your portfolio link is ready');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function stop() {
    setBusy('stop');
    setError(null);
    try {
      await api.removePortfolio(share);
      onUnshared();
      notify?.('Link turned off');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      notify?.('Link copied');
    } catch {
      setError('Couldn’t copy. Select the link and copy it by hand.');
    }
  }

  async function send() {
    try {
      if (!web) return void (await Share.share({ message: `${message} ${url}` }));
      const file = poster ? new File([poster.blob], 'pokemon-portfolio.jpg', { type: 'image/jpeg' }) : null;
      const data = { title, text: message, url };
      if (file && navigator.canShare?.({ files: [file] })) data.files = [file];
      if (navigator.share) await navigator.share(data);
      else await copy();
    } catch (e) {
      // Closing the share menu is not an error.
      if (e?.name !== 'AbortError') setError('Sharing didn’t open. Copy the link instead.');
    }
  }

  function savePicture() {
    const a = document.createElement('a');
    a.href = poster.url;
    a.download = 'pokemon-portfolio.jpg';
    a.click();
  }

  return (
    <Modal animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.safe}>
        <View style={s.top}>
          <Text style={s.topTitle}>Share your portfolio</Text>
          <TouchableOpacity onPress={onClose} accessibilityLabel="Close">
            <Ionicons name="close" size={26} color={c.text} />
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={s.page}>
          {priv ? (
            <Panel style={{ gap: 8 }}>
              <Text style={s.h2}>Your collection is set to private</Text>
              <Text style={s.muted}>Turn off “Keep my collection private” in Settings to share your portfolio.</Text>
            </Panel>
          ) : (
            <>
              <Panel style={{ gap: 12 }}>
                <Text style={s.h2}>{share ? 'Your link' : 'Get a link to your portfolio'}</Text>
                {share ? (
                  <>
                    <Text style={s.link} selectable accessibilityLabel="Portfolio link">{url}</Text>
                    <View style={s.row}>
                      <Button icon="share-outline" label="Share" onPress={send} style={{ flexGrow: 1 }} />
                      {web ? <Button secondary icon="copy-outline" label="Copy link" onPress={copy} style={{ flexGrow: 1 }} /> : null}
                    </View>
                    <Text style={s.muted}>
                      Shared {shortDate(share.at)}: {plural(share.cards, 'card')}, {money(share.total)}.
                      {stale ? ' Your portfolio has changed since then.' : ''}
                    </Text>
                    {stale ? <Button secondary icon="refresh" label="Update the shared portfolio" loading={busy === 'publish'} onPress={publish} /> : null}
                  </>
                ) : (
                  <>
                    <Text style={s.text}>
                      {plural(stats.cards, 'card')} worth {money(stats.total)}, on a page anyone with the link can open.
                    </Text>
                    <Button icon="link-outline" label="Create my link" loading={busy === 'publish'} onPress={publish} />
                  </>
                )}
                {error ? <Text style={s.error}>{error}</Text> : null}
                <Text style={s.muted}>
                  The page shows your username, your cards and what they’re worth, as they are when you share. It doesn’t change when you add cards until you update it.
                </Text>
              </Panel>

              {posterSupported ? (
                <Panel style={{ gap: 12 }}>
                  <Text style={s.h2}>Picture to post</Text>
                  {poster ? <Image source={{ uri: poster.url }} style={s.poster} resizeMode="contain" accessibilityLabel={`${title}: ${money(stats.total)}`} /> : <View style={s.poster} />}
                  <Button secondary icon="download-outline" label="Save picture" disabled={!poster} onPress={savePicture} />
                </Panel>
              ) : null}

              {share ? <Button secondary icon="eye-off-outline" label="Turn off my link" loading={busy === 'stop'} onPress={stop} /> : null}
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
