// What someone sees when they open a shared link (/p/<id>): the cards, read-only, with a way to
// start their own.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Text, useWindowDimensions, View } from 'react-native';
import { api } from '../api';
import { useNav } from '../nav';
import { itemsFromSnapshot, portfolioStats, sizeLabel } from '../portfolio';
import CardBrowser, { BROWSER_WIDTH } from '../portfolio/CardBrowser';
import Stage from '../portfolio/Stage';
import Total from '../portfolio/Total';
import { money, relativeDate, space, type } from '../theme';
import { Brand, Button, Chip, ChipRow, EmptyState, IconButton, Sheet, Skeleton, TextField, useStyles, useToast } from '../ui';
import { takeInlinePortfolio } from './sharedPortfolio';

const styles = (c) => ({
  bar: { minHeight: 56, paddingLeft: space.lg, paddingRight: space.lg, flexDirection: 'row', alignItems: 'center', gap: space.xs },
  make: { minHeight: 44, paddingVertical: 8, paddingHorizontal: space.lg },
  head: { paddingHorizontal: space.lg, paddingTop: space.sm, gap: space.lg, overflow: 'hidden' },
  wide: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: space.xl },
  h1: { ...type.heading, color: c.text },
  muted: { ...type.small, color: c.muted },
  footer: { padding: space.xl, gap: space.sm, alignItems: 'center' },
  small: { ...type.small, color: c.muted, textAlign: 'center', maxWidth: 440 },
});

const REASONS = ['Offensive name', 'Not really Pokémon cards', 'Fake prices', 'Something else'];

function ReportSheet({ id, onClose }) {
  const toast = useToast();
  const [reason, setReason] = useState(null);
  const [details, setDetails] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);

  async function send() {
    setSending(true);
    setError(null);
    try {
      await api.reportPortfolio(id, [reason, details.trim()].filter(Boolean).join(': '));
      toast('Thanks. We’ll take a look.');
      onClose();
    } catch (e) {
      setError(`That wasn’t sent. ${e.message}`);
      setSending(false);
    }
  }

  return (
    <Sheet title="Report this page" onClose={onClose} footer={<Button label={error ? 'Try again' : 'Send report'} loading={sending} disabled={!reason && !details.trim()} onPress={send} />}>
      <ChipRow wrap>
        {REASONS.map((r) => (
          <Chip key={r} label={r} selected={r === reason} onPress={() => setReason(r === reason ? null : r)} />
        ))}
      </ChipRow>
      <TextField label="Anything to add?" value={details} onChangeText={setDetails} maxLength={400} multiline error={error} />
    </Sheet>
  );
}

function Loading({ width }) {
  const s = useStyles(styles);
  const tile = Math.floor((width - space.lg * 2 - 24) / 3);
  return (
    <View style={s.head} role="status" aria-label="Loading">
      <View style={{ gap: space.sm }}>
        <Skeleton width={160} height={22} />
        <Skeleton width={220} height={46} />
        <Skeleton width={120} height={16} />
      </View>
      <Skeleton height={200} radius={16} />
      <Skeleton height={48} radius={12} />
      <View style={{ flexDirection: 'row', gap: 12 }}>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} width={tile} height={Math.round(tile * (88 / 63))} radius={6} />
        ))}
      </View>
    </View>
  );
}

// What the server calls someone who gave no name.
const UNNAMED = 'A collector';
const headline = (name) => (!name || name === UNNAMED ? 'A Pokémon card collection' : `${name}’s collection`);

export default function PublicPortfolioScreen({ id, onStart }) {
  const s = useStyles(styles);
  const { width: windowWidth } = useWindowDimensions();
  const [portfolio, setPortfolio] = useState(() => takeInlinePortfolio(id));
  const [error, setError] = useState(null);
  const [tries, setTries] = useState(0);
  const [reporting, setReporting] = useState(false);
  const [prefs, setPrefs] = useState({ view: 'grid', sort: 'value' });
  const { open } = useNav();

  useEffect(() => {
    if (portfolio?.id === id && !tries) return undefined; // it came with the page
    const controller = new AbortController();
    setError(null);
    api.portfolio(id, { signal: controller.signal }).then(setPortfolio, (e) => controller.signal.aborted || setError(e));
    return () => controller.abort();
  }, [id, tries]);

  const items = useMemo(() => itemsFromSnapshot(portfolio?.items), [portfolio]);
  const stats = useMemo(() => portfolioStats(items), [items]);

  useEffect(() => {
    if (Platform.OS === 'web' && portfolio) document.title = `${headline(portfolio.name)}: ${money(stats.total)}`;
  }, [portfolio, stats]);

  const look = useCallback((item) => open('spotlight', { itemId: item.id, items }), [open, items]);
  const width = Math.min(windowWidth, BROWSER_WIDTH);
  const wide = width >= 760;
  const column = wide ? Math.floor(width / 2) - space.xxl : width - space.lg * 2;
  const gone = error?.code === 'not-shared' || error?.status === 404;

  return (
    <View style={{ flex: 1 }}>
      <View style={s.bar}>
        <View style={{ flex: 1 }}>
          <Brand />
        </View>
        {portfolio ? <IconButton icon="flag-outline" label="Report this page" onPress={() => setReporting(true)} /> : null}
        {error ? null : <Button label="Make yours" onPress={onStart} style={s.make} />}
      </View>
      {portfolio ? (
        <CardBrowser
          items={items}
          prefs={prefs}
          setPrefs={(patch) => setPrefs((old) => ({ ...old, ...patch }))}
          onOpen={look}
          header={
            <View style={[s.head, wide && s.wide]}>
              <View style={{ width: column, gap: 2 }}>
                <Text role="heading" aria-level={1} style={s.h1} numberOfLines={2}>
                  {headline(portfolio.name)}
                </Text>
                <Total value={stats.total} room={column} max={wide ? 72 : 52} />
                <Text style={s.muted}>
                  {sizeLabel(stats)} · shared {relativeDate(portfolio.updatedAt)}
                </Text>
              </View>
              <Stage items={stats.finest} width={column} cardWidth={wide ? 190 : Math.round(Math.min(column * 0.4, 165))} onOpen={look} />
            </View>
          }
          footer={
            <View style={s.footer}>
              <Text style={s.small}>Prices are from the day this was shared. What a card really sells for depends on its condition.</Text>
              <Text style={s.small}>Poke Fire is not affiliated with Pokémon, Nintendo, Creatures or GAME FREAK.</Text>
            </View>
          }
        />
      ) : error ? (
        <EmptyState
          icon={gone ? 'link-outline' : 'cloud-offline-outline'}
          title={gone ? 'This page isn’t shared any more' : 'This page didn’t load'}
          text={gone ? 'The owner turned it off, or the address has a typo.' : error.message}
          action={gone ? <Button label="Make your own" onPress={onStart} /> : <Button label="Try again" onPress={() => setTries((n) => n + 1)} />}
        />
      ) : (
        <Loading width={width} />
      )}
      {reporting ? <ReportSheet id={id} onClose={() => setReporting(false)} /> : null}
    </View>
  );
}
