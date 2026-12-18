// The top of your collection: what it's worth, how that has changed, and its best cards.
import React, { useMemo, useState } from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import { plural } from '../portfolio';
import BackupNudge from '../settings/BackupNudge';
import { radius, relativeDate, shortDate, space, tabular, type, useTheme } from '../theme';
import { Button, Icon, IconButton, Panel, Row, Spinner, useStyles } from '../ui';
import { within } from './chart';
import Stage from './Stage';
import Total from './Total';
import ValueChart from './ValueChart';
import { freshness, movement, signedMoney } from './worth';

const CHART_DAYS = 90;
const CHART_HEIGHT = 56;

const styles = (c) => ({
  head: { paddingHorizontal: space.lg, paddingTop: space.xs, paddingBottom: space.xs, gap: space.md, overflow: 'hidden' },
  wide: { flexDirection: 'row', alignItems: 'center', gap: space.xxl, paddingTop: space.xl, paddingBottom: space.lg },
  top: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: space.xs },
  h1: { ...type.label, color: c.muted, flex: 1 },
  busy: { width: 44, alignItems: 'center' },
  share: { minHeight: 44, paddingVertical: 8, paddingHorizontal: 16 },
  change: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 20 },
  changeText: { ...type.small, ...tabular, fontWeight: '600' },
  muted: { ...type.small, color: c.muted },
  tools: { flexDirection: 'row', gap: space.sm },
  toolsTight: { gap: 4 },
  tool: { flex: 1, minWidth: 0, minHeight: 64, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 1, borderRadius: radius.md, borderWidth: 1, borderColor: c.line, backgroundColor: c.panel },
  toolOn: { backgroundColor: c.soft },
  toolText: { ...type.caption, color: c.text },
});

const TOOLS = [
  { key: 'insights', label: 'Insights', icon: 'stats-chart-outline' },
  { key: 'sets', label: 'Sets', icon: 'library-outline' },
  { key: 'triage', label: 'Sort my cards', icon: 'file-tray-full-outline' },
  { key: 'show', label: 'Card show', icon: 'storefront-outline' },
];

function Value({ stats, history, lastRefresh, progress, width, onRefresh, onShare }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const [day, setDay] = useState(null);
  const points = useMemo(() => within(history, CHART_DAYS), [history]);
  const move = movement(stats.total, stats.change);
  const [first, last] = [points[0], points.at(-1)];
  const charted = points.length > 1;
  const updating = progress && (progress.total ? `Updating prices: ${progress.done.toLocaleString('en-US')} of ${progress.total.toLocaleString('en-US')}` : 'Updating prices');
  const status = updating || freshness(relativeDate(lastRefresh)) || 'Prices from when you added each card';

  return (
    <View style={{ gap: 2 }}>
      <View style={s.top}>
        <Text role="heading" aria-level={1} style={s.h1}>
          Your collection
        </Text>
        {progress ? (
          <View style={s.busy}>
            <Spinner label="Updating prices" color={c.muted} />
          </View>
        ) : (
          <IconButton icon="refresh" label="Update prices" color={c.muted} onPress={onRefresh} />
        )}
        <Button secondary icon="share-outline" label="Share" onPress={onShare} style={s.share} />
      </View>
      <Total value={stats.total} fixed={day?.total} room={width} max={width > 440 ? 64 : 48} />
      <View style={s.change}>
        {move && !day && !progress ? (
          <>
            <Icon name={move.amount > 0 ? 'arrow-up' : 'arrow-down'} size={16} color={move.amount > 0 ? c.good : c.bad} />
            <Text style={[s.changeText, { color: move.amount > 0 ? c.good : c.bad }]}>
              {signedMoney(move.amount)}
              {move.percent ? ` (${Math.abs(move.percent)}%)` : ''}
            </Text>
          </>
        ) : null}
        <Text style={[s.muted, { flexShrink: 1 }]} role="status" aria-live="polite" numberOfLines={1}>
          {day ? `${shortDate(day.date)} · ${plural(day.cards, 'card')}` : status}
        </Text>
      </View>
      {charted ? (
        <View style={{ marginTop: space.sm }}>
          <ValueChart
            points={points}
            width={width}
            height={CHART_HEIGHT}
            onScrub={setDay}
            label={`Value over time: from $${first.total.toLocaleString('en-US')} on ${shortDate(first.date)} to $${last.total.toLocaleString('en-US')} on ${shortDate(last.date)}`}
          />
        </View>
      ) : null}
    </View>
  );
}

/** `notices` are [{ key, icon, title, onPress }], things the owner should look at. */
export default function ValueHeader({ width, stats, notices, onTool, onOpenCard, ...value }) {
  const s = useStyles(styles);
  const { height } = useWindowDimensions();
  const inner = width - space.lg * 2;
  const wide = width >= 760;
  const half = Math.floor((inner - space.xxl) / 2);
  const column = wide ? half : inner;
  // Short phones get a smaller fan, so the cards below still show on the first screen.
  const cardWidth = wide ? 176 : Math.round(Math.min(column * 0.36, (height - 480) * 0.36, 150));

  const rows = notices.length ? (
    <Panel flush>
      {notices.map((n) => (
        <Row key={n.key} icon={n.icon} title={n.title} onPress={n.onPress} />
      ))}
    </Panel>
  ) : null;
  const tools = (
    <View style={[s.tools, width < 380 && s.toolsTight]}>
      {TOOLS.map((t) => (
        <Pressable key={t.key} role="button" onPress={() => onTool(t.key)} style={(p) => [s.tool, (p.pressed || p.hovered) && s.toolOn]}>
          <Icon name={t.icon} size={22} />
          <Text style={[s.toolText, width < 380 && { fontSize: 11.5 }]} numberOfLines={1}>
            {t.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
  const stage = <Stage items={stats.finest} width={column} cardWidth={Math.max(84, cardWidth)} onOpen={onOpenCard} />;

  if (wide) {
    return (
      <View style={[s.head, s.wide]}>
        <View style={{ width: half, gap: space.lg }}>
          <Value stats={stats} width={column} {...value} />
          <BackupNudge />
          {rows}
          {tools}
        </View>
        {stage}
      </View>
    );
  }
  return (
    <View style={s.head}>
      <Value stats={stats} width={column} {...value} />
      <BackupNudge />
      {rows}
      {stage}
      {tools}
    </View>
  );
}
