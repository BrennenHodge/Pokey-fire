// The portfolio page: one big number, the best cards fanned out, a few stats, then every
// card as a binder page or a ranked list. Used for your own portfolio and for shared links.
import React, { useMemo, useState } from 'react';
import { FlatList, Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { itemValue } from '../collection';
import { percent, plural, portfolioStats } from '../portfolio';
import { money, ORANGE, shortDate, useTheme } from '../theme';
import { Button, Chip, useStyles } from '../ui';
import CardFan from './CardFan';
import HoloCard from './HoloCard';
import { useCountUp } from './motion';

const web = Platform.OS === 'web';
const PAGE = 16;
const GAP = 10;

const styles = (c) => ({
  head: { padding: PAGE, gap: 14 },
  stage: { borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  stageText: { gap: 6 },
  eyebrow: { color: 'rgba(255,255,255,0.72)', fontSize: 12, fontWeight: '800', letterSpacing: 1.4 },
  total: { color: '#ffffff', fontWeight: '900', fontVariant: ['tabular-nums'] },
  stageMeta: { color: 'rgba(255,255,255,0.74)', fontSize: 14, lineHeight: 20 },
  up: { color: '#4ade80', fontSize: 14, fontWeight: '700' },
  down: { color: '#f87171', fontSize: 14, fontWeight: '700' },
  fanCaption: { color: 'rgba(255,255,255,0.74)', fontSize: 13, lineHeight: 19, textAlign: 'center' },
  fanStrong: { color: '#ffffff', fontWeight: '800' },
  actions: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  tile: { backgroundColor: c.panel, borderWidth: 1, borderColor: c.line, borderRadius: 16, padding: 14, gap: 2 },
  tileLabel: { color: c.muted, fontSize: 12, fontWeight: '700' },
  tileValue: { color: c.text, fontSize: 22, fontWeight: '900', fontVariant: ['tabular-nums'] },
  tileSub: { color: c.muted, fontSize: 12, lineHeight: 17 },
  charts: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  chart: { backgroundColor: c.panel, borderWidth: 1, borderColor: c.line, borderRadius: 16, padding: 16, gap: 12 },
  h2: { color: c.text, fontSize: 17, fontWeight: '800' },
  barTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 },
  barLabel: { color: c.text, fontSize: 14, fontWeight: '700', flexShrink: 1 },
  barValue: { color: c.text, fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  barSub: { color: c.muted, fontSize: 12 },
  track: { height: 8, borderRadius: 4, backgroundColor: c.line, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4, backgroundColor: ORANGE },
  listHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  viewToggle: { flexDirection: 'row', borderWidth: 1, borderColor: c.line, borderRadius: 12, overflow: 'hidden' },
  viewBtn: { paddingVertical: 8, paddingHorizontal: 14, minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.bg },
  viewBtnOn: { backgroundColor: c.panel },
  viewText: { color: c.muted, fontSize: 13, fontWeight: '700' },
  viewTextOn: { color: c.text, fontWeight: '800' },
  sorts: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  muted: { color: c.muted, fontSize: 13, lineHeight: 19 },
  pill: { position: 'absolute', left: 5, bottom: 5, backgroundColor: 'rgba(10,10,12,0.82)', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  pillText: { color: '#ffffff', fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  badge: { position: 'absolute', top: 5, right: 5, backgroundColor: ORANGE, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  badgeText: { color: '#ffffff', fontSize: 12, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: PAGE, borderTopWidth: 1, borderColor: c.line },
  rank: { color: c.muted, fontSize: 13, fontWeight: '800', width: 26, textAlign: 'right', fontVariant: ['tabular-nums'] },
  rowName: { color: c.text, fontSize: 15, fontWeight: '800', flexShrink: 1 },
  rowValue: { color: c.text, fontSize: 15, fontWeight: '900', fontVariant: ['tabular-nums'] },
  empty: { padding: 24, borderWidth: 1, borderStyle: 'dashed', borderColor: c.line, borderRadius: 16, alignItems: 'center', gap: 12 },
  emptyTitle: { color: c.text, fontSize: 18, fontWeight: '800' },
});

const SORTS = {
  value: { label: 'Value', fn: (a, b) => itemValue(b) - itemValue(a) },
  recent: { label: 'Newest', fn: (a, b) => (b.addedAt || 0) - (a.addedAt || 0) },
  name: { label: 'Name', fn: (a, b) => a.name.localeCompare(b.name) },
  set: { label: 'Set', fn: (a, b) => (a.setName || '').localeCompare(b.setName || '') || itemValue(b) - itemValue(a) },
};

// Digits in a heavy system font run about 0.58em wide; shrink the total until it fits.
const fitFont = (text, room, max) => Math.max(26, Math.min(max, Math.floor(room / (text.length * 0.58))));

function Total({ value, room, max }) {
  const s = useStyles(styles);
  const shown = useCountUp(value);
  const size = fitFont(money(value), room, max);
  return (
    <Text style={[s.total, { fontSize: size, lineHeight: Math.round(size * 1.08), opacity: shown == null ? 0 : 1 }]} accessibilityLabel={`Total value ${money(value)}`} numberOfLines={1}>
      {money(shown ?? value)}
    </Text>
  );
}

function BarList({ title, note, rows, style }) {
  const s = useStyles(styles);
  const max = Math.max(...rows.map((r) => r.value), 0.01);
  return (
    <View style={[s.chart, style]}>
      <View style={{ gap: 2 }}>
        <Text style={s.h2}>{title}</Text>
        {note ? <Text style={s.barSub}>{note}</Text> : null}
      </View>
      {rows.map((r) => (
        <View key={r.label} style={{ gap: 5 }} accessible accessibilityLabel={`${r.label}: ${money(r.value)}, ${plural(r.cards, 'card')}`}>
          <View style={s.barTop}>
            <Text style={s.barLabel} numberOfLines={1}>{r.label}</Text>
            <Text style={s.barValue}>{money(r.value)}</Text>
          </View>
          <View style={s.track}>
            <View style={[s.fill, { width: `${Math.max(1.5, (r.value / max) * 100)}%` }]} />
          </View>
          <Text style={s.barSub}>{plural(r.cards, 'card')}</Text>
        </View>
      ))}
    </View>
  );
}

const hover = web ? { cursor: 'pointer', transitionProperty: 'transform', transitionDuration: '150ms', transitionTimingFunction: 'ease-out' } : null;

/**
 * `owner` adds the share and price-update buttons. `emptyAction` is shown when there are
 * no cards yet. `footer` is rendered under the cards.
 */
export default function Showcase({ name, items, owner = false, lastRefresh, refreshing, onRefresh, onShare, onOpenItem, emptyAction, footer }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const [sort, setSort] = useState('value');
  const [view, setView] = useState('binder');

  const contentW = Math.min(windowWidth, 1100) - PAGE * 2;
  const wide = contentW >= 760;
  const pad = wide ? 32 : 20;
  const stats = useMemo(() => portfolioStats(items), [items]);
  const sorted = useMemo(() => (sort === 'value' ? stats.ranked : [...items].sort(SORTS[sort].fn)), [items, sort, stats]);
  const ranks = useMemo(() => new Map(stats.ranked.map((item, i) => [item.id, i + 1])), [stats]);

  const columns = contentW < 480 ? 3 : Math.max(4, Math.min(7, Math.floor(contentW / 150)));
  const tileW = Math.floor((contentW - GAP * (columns - 1)) / columns);
  const fanW = wide ? Math.min(470, Math.floor(contentW * 0.48)) : contentW - pad * 2;
  const textW = wide ? contentW - pad * 2 - fanW - 24 : contentW - pad * 2;
  const statW = Math.floor(wide ? (contentW - GAP * 3) / 4 : (contentW - GAP) / 2);
  const chartW = wide ? Math.floor((contentW - GAP) / 2) : contentW;
  const has = items.length > 0;

  const tiles = has
    ? [
        { label: 'Most valuable card', value: money(itemValue(stats.best)), sub: stats.best.name },
        { label: 'Average card', value: money(stats.average), sub: `across ${plural(stats.cards, 'card')}` },
        { label: `Top ${stats.top.length} cards`, value: percent(stats.topShare), sub: 'of the total value' },
        { label: 'Sets', value: String(stats.setCount), sub: stats.setRows[0] ? `most value in ${stats.setRows[0].label}` : '' },
      ]
    : [];

  const header = (
    <View style={s.head}>
      <LinearGradient colors={['#40200d', '#1a110d', '#0a0a0c']} locations={[0, 0.45, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.stage, { padding: pad, gap: wide ? 24 : 18, flexDirection: wide ? 'row' : 'column', alignItems: wide ? 'center' : 'stretch' }]}>
        <View style={[s.stageText, wide && { flex: 1 }]}>
          <Text style={s.eyebrow}>{name ? `${name.toUpperCase()}’S PORTFOLIO` : 'MY PORTFOLIO'}</Text>
          <Total value={stats.total} room={textW} max={wide ? 72 : 54} />
          {lastRefresh && Math.abs(stats.change) >= 0.01 ? (
            <Text style={stats.change > 0 ? s.up : s.down}>
              {stats.change > 0 ? '▲' : '▼'} {money(Math.abs(stats.change))} since the last price check
            </Text>
          ) : null}
          <Text style={s.stageMeta}>
            {has ? `${plural(stats.cards, 'card')} · ${stats.unique.toLocaleString('en-US')} unique · ${plural(stats.setCount, 'set')}` : 'Every card you scan is added here with its market value.'}
          </Text>
          {wide && has && owner ? (
            <View style={[s.actions, { marginTop: 14 }]}>
              <Button icon="share-outline" label="Share portfolio" onPress={onShare} />
              <Button secondary icon="refresh" label="Update prices" loading={refreshing} onPress={onRefresh} />
            </View>
          ) : null}
        </View>
        {has ? (
          <View style={{ gap: 6, alignItems: 'center' }}>
            <CardFan items={stats.top} width={fanW} onOpen={onOpenItem} />
            {stats.top.length > 1 ? (
              <Text style={s.fanCaption}>
                Top {stats.top.length} cards: <Text style={s.fanStrong}>{money(stats.topValue)}</Text>
              </Text>
            ) : null}
          </View>
        ) : null}
        {!wide && has && owner ? (
          <View style={s.actions}>
            <Button icon="share-outline" label="Share portfolio" onPress={onShare} style={{ flexGrow: 1 }} />
            <Button secondary icon="refresh" label="Update prices" loading={refreshing} onPress={onRefresh} style={{ flexGrow: 1 }} />
          </View>
        ) : null}
      </LinearGradient>

      {!has && emptyAction ? (
        <View style={s.empty}>
          <Text style={s.emptyTitle}>Your portfolio is empty</Text>
          <Text style={[s.muted, { textAlign: 'center' }]}>Scan a card to see what it’s worth. It lands here with its real artwork and price.</Text>
          {emptyAction}
        </View>
      ) : null}

      {has ? (
        <>
          <View style={s.tiles}>
            {tiles.map((t) => (
              <View key={t.label} style={[s.tile, { width: statW }]}>
                <Text style={s.tileLabel} numberOfLines={1}>{t.label}</Text>
                <Text style={s.tileValue} numberOfLines={1} adjustsFontSizeToFit>{t.value}</Text>
                <Text style={s.tileSub} numberOfLines={2}>{t.sub}</Text>
              </View>
            ))}
          </View>

          <View style={s.charts}>
            <BarList title="Value by set" rows={stats.setRows} style={{ width: chartW }} />
            <BarList title="Value by card price" note="Grouped by what one copy is worth" rows={stats.tierRows} style={{ width: chartW }} />
          </View>

          {owner && lastRefresh ? <Text style={s.muted}>Prices checked {shortDate(lastRefresh)}. Values are market prices for ungraded Near Mint copies.</Text> : null}
          {stats.unpriced ? <Text style={s.muted}>{plural(stats.unpriced, 'card')} with no market price yet count as $0.</Text> : null}

          <View style={s.listHead}>
            <Text style={s.h2}>All {stats.unique.toLocaleString('en-US')} cards</Text>
            <View style={s.viewToggle} accessibilityRole="tablist">
              {[
                ['binder', 'Binder', 'grid-outline'],
                ['list', 'List', 'list-outline'],
              ].map(([key, label, icon]) => (
                <Pressable key={key} onPress={() => setView(key)} style={[s.viewBtn, view === key && s.viewBtnOn]} accessibilityRole="tab" accessibilityState={{ selected: view === key }}>
                  <Ionicons name={icon} size={16} color={view === key ? c.text : c.muted} />
                  <Text style={[s.viewText, view === key && s.viewTextOn]}>{label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.sorts}>
            <Text style={s.muted}>Sort by</Text>
            {Object.entries(SORTS).map(([k, v]) => (
              <Chip key={k} label={v.label} on={sort === k} onPress={() => setSort(k)} />
            ))}
          </ScrollView>
        </>
      ) : null}
    </View>
  );

  const binderTile = (item) => (
    <Pressable
      key={item.id}
      onPress={() => onOpenItem?.(item)}
      accessibilityRole="button"
      accessibilityLabel={`${item.name}, ${item.setName}, ${money(itemValue(item))}`}
      style={({ hovered, pressed }) => [{ width: tileW, borderRadius: tileW * 0.045, transform: [{ translateY: hovered ? -4 : 0 }, { scale: pressed ? 0.97 : 1 }] }, hover]}
    >
      <HoloCard uri={item.image} width={tileW} name={item.name} caption={item.setName} />
      <View style={s.pill}>
        <Text style={s.pillText}>{item.priceSource === 'cardmarket' ? '≈ ' : ''}{item.price ? money(itemValue(item)) : 'No price'}</Text>
      </View>
      {item.quantity > 1 ? (
        <View style={s.badge}>
          <Text style={s.badgeText}>×{item.quantity}</Text>
        </View>
      ) : null}
    </Pressable>
  );

  const topValue = stats.best ? itemValue(stats.best) || 1 : 1;
  const listRow = ({ item }) => {
    const value = itemValue(item);
    return (
      <Pressable
        onPress={() => onOpenItem?.(item)}
        accessibilityRole="button"
        accessibilityLabel={`Number ${ranks.get(item.id)}: ${item.name}, ${money(value)}`}
        style={({ hovered, pressed }) => [s.row, (hovered || pressed) && { backgroundColor: c.panel }, web && { cursor: 'pointer' }]}
      >
        <Text style={s.rank}>{ranks.get(item.id)}</Text>
        <HoloCard uri={item.image} width={40} name="" />
        <View style={{ flex: 1, gap: 4 }}>
          <View style={s.barTop}>
            <Text style={s.rowName} numberOfLines={1}>{item.name}</Text>
            <Text style={s.rowValue}>{item.priceSource === 'cardmarket' ? '≈ ' : ''}{money(value)}</Text>
          </View>
          <View style={s.barTop}>
            <Text style={[s.barSub, { flexShrink: 1 }]} numberOfLines={1}>
              {[item.setName && `${item.setName}${item.number ? ` #${item.number}` : ''}`, item.variantLabel, item.quantity > 1 && `${item.quantity} × ${money(item.price)}`].filter(Boolean).join(' · ')}
            </Text>
            <Text style={s.barSub}>{percent(stats.total ? value / stats.total : 0)}</Text>
          </View>
          <View style={s.track}>
            <View style={[s.fill, { width: `${Math.max(1, (value / topValue) * 100)}%` }]} />
          </View>
        </View>
      </Pressable>
    );
  };

  // The binder is one list row per shelf of cards, so switching between binder and list
  // keeps the same list (and your place on the page) instead of starting over at the top.
  const binder = view === 'binder';
  const shelves = useMemo(() => {
    const rows = [];
    for (let i = 0; i < sorted.length; i += columns) rows.push({ id: `shelf-${sorted[i].id}`, cards: sorted.slice(i, i + columns) });
    return rows;
  }, [sorted, columns]);
  return (
    <FlatList
      data={!has ? [] : binder ? shelves : sorted}
      keyExtractor={(i) => i.id}
      ListHeaderComponent={header}
      ListFooterComponent={footer}
      contentContainerStyle={{ paddingBottom: 30 }}
      initialNumToRender={binder ? 4 : 10}
      windowSize={9}
      renderItem={({ item }) => (item.cards ? <View style={{ flexDirection: 'row', gap: GAP, paddingHorizontal: PAGE, marginBottom: GAP }}>{item.cards.map(binderTile)}</View> : listRow({ item }))}
    />
  );
}
