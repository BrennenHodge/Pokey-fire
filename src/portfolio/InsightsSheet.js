// What a collection is made of: what moved, which sets hold the value, what it cost.
import React, { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useCan } from '../billing';
import { useNav } from '../nav';
import { percent, plural, portfolioStats } from '../portfolio';
import { FREE } from '../pro';
import { money, ORANGE, shortDate, space, tabular, type, useTheme } from '../theme';
import { CardImage, Segmented, Sheet, useStyles } from '../ui';
import { ProLock } from '../upgrade/ProLock';
import { movers } from '../value/insights';
import { RANGES, within } from './chart';
import { gains } from './gains';
import ValueChart from './ValueChart';
import { signedMoney } from './worth';

const styles = (c) => ({
  section: { gap: space.md },
  h2: { ...type.heading, color: c.text },
  muted: { ...type.small, color: c.muted },
  ends: { flexDirection: 'row', justifyContent: 'space-between' },
  big: { ...type.title, ...tabular, color: c.text },
  move: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60, paddingVertical: 4, marginHorizontal: -space.sm, paddingHorizontal: space.sm, borderRadius: 10 },
  pressed: { backgroundColor: c.soft },
  name: { ...type.label, color: c.text },
  amount: { ...type.label, ...tabular },
  barTop: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
  barLabel: { ...type.small, fontWeight: '600', color: c.text, flexShrink: 1 },
  barValue: { ...type.small, ...tabular, color: c.text },
  track: { height: 8, borderRadius: 4, backgroundColor: c.soft, overflow: 'hidden' },
  bar: { height: 8, borderTopRightRadius: 4, borderBottomRightRadius: 4, backgroundColor: ORANGE },
});

function Section({ title, children }) {
  const s = useStyles(styles);
  return (
    <View style={s.section}>
      <Text role="heading" aria-level={2} style={s.h2}>
        {title}
      </Text>
      {children}
    </View>
  );
}

function History({ history }) {
  const s = useStyles(styles);
  const { open } = useNav();
  const full = useCan('history'); // without Pro, the past month
  const [range, setRange] = useState('30');
  const [width, setWidth] = useState(0);
  const locked = (r) => !full && r.days > FREE.historyDays;
  const choose = (key) => (locked(RANGES.find((r) => r.key === key)) ? open('pro', { feature: 'history' }) : setRange(key));
  const [day, setDay] = useState(null);
  const points = useMemo(() => within(history, RANGES.find((r) => r.key === range).days), [history, range]);
  const [first, last] = [points[0], points.at(-1)];
  const shown = day ?? last;
  return (
    <Section title="Value over time">
      {shown ? (
        <View>
          <Text style={s.big}>{money(shown.total)}</Text>
          <Text style={s.muted}>
            {shortDate(shown.date)} · {plural(shown.cards, 'card')}
          </Text>
        </View>
      ) : null}
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {points.length > 1 ? (
          <>
            <ValueChart points={points} width={width} height={140} onScrub={setDay} label={`From ${money(first.total)} on ${shortDate(first.date)} to ${money(last.total)} on ${shortDate(last.date)}`} />
            <View style={s.ends}>
              <Text style={s.muted}>{shortDate(first.date)}</Text>
              <Text style={s.muted}>{shortDate(last.date)}</Text>
            </View>
          </>
        ) : (
          <Text style={s.muted}>The chart needs two different days. Open the app again tomorrow.</Text>
        )}
      </View>
      {history.length > 1 ? <Segmented label="Period" options={RANGES.map((r) => (locked(r) ? { ...r, icon: 'lock-closed-outline' } : r))} value={range} onChange={choose} /> : null}
    </Section>
  );
}

function Mover({ move, onOpen }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const { item, change } = move;
  return (
    <Pressable role="button" onPress={() => onOpen(item)} style={(p) => [s.move, (p.pressed || p.hovered) && s.pressed]}>
      <CardImage uri={item.image} width={36} name={item.name} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.name} numberOfLines={1}>
          {item.name}
        </Text>
        <Text style={s.muted} numberOfLines={1}>
          {item.setName}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={[s.amount, { color: change > 0 ? c.good : c.bad }]}>{signedMoney(change)}</Text>
        <Text style={s.muted}>{move.percent == null ? money(item.price) : `${Math.abs(move.percent)}% ${change > 0 ? 'up' : 'down'}`}</Text>
      </View>
    </Pressable>
  );
}

function Bars({ rows, total }) {
  const s = useStyles(styles);
  const max = Math.max(...rows.map((r) => r.value), 0.01);
  return rows.map((r) => (
    <View key={r.label} style={{ gap: 6 }}>
      <View style={s.barTop}>
        <Text style={s.barLabel} numberOfLines={1}>
          {r.label}
        </Text>
        <Text style={s.barValue}>
          {money(r.value)} <Text style={{ color: s.muted.color }}>{percent(total ? r.value / total : 0)}</Text>
        </Text>
      </View>
      <View style={s.track}>
        <View style={[s.bar, { width: `${Math.max(1, (r.value / max) * 100)}%` }]} />
      </View>
    </View>
  ));
}

export default function InsightsSheet({ items, history, onOpen, onClose }) {
  const s = useStyles(styles);
  const analysis = useCan('analysis');
  const stats = useMemo(() => portfolioStats(items), [items]);
  const { gainers, losers } = useMemo(() => movers(items), [items]);
  const gain = useMemo(() => gains(items), [items]);
  const few = stats.finest.length;
  const fewValue = stats.finest.reduce((sum, i) => sum + (i.price || 0), 0);

  return (
    <Sheet title="Insights" onClose={onClose}>
      <View style={{ gap: space.xxl }}>
        <History history={history} />
        {analysis ? null : <ProLock feature="analysis" text="With Pro: which cards are going up and down, which sets hold the value, and what you paid against what it’s worth now." />}
        {analysis && gainers.length ? (
          <Section title="Going up">
            <View>
              {gainers.map((m) => (
                <Mover key={m.item.id} move={m} onOpen={onOpen} />
              ))}
            </View>
          </Section>
        ) : null}
        {analysis && losers.length ? (
          <Section title="Going down">
            <View>
              {losers.map((m) => (
                <Mover key={m.item.id} move={m} onOpen={onOpen} />
              ))}
            </View>
          </Section>
        ) : null}
        {analysis && stats.total > 0 ? (
          <Section title="Value by set">
            <Bars rows={stats.setRows} total={stats.total} />
          </Section>
        ) : null}
        {analysis && stats.total > 0 ? (
          <Section title="Value by card price">
            <Bars rows={stats.tierRows} total={stats.total} />
            {items.length > 5 && few > 1 ? (
              <Text style={s.muted}>
                One copy each of your {few} most valuable cards is {percent(fewValue / stats.total)} of the total.
              </Text>
            ) : null}
          </Section>
        ) : null}
        {analysis && gain ? (
          <Section title="What you paid">
            <Text style={s.muted}>
              {plural(gain.cards, 'card')} cost you {money(gain.paid)} and {gain.cards === 1 ? 'is' : 'are'} worth {money(gain.value)} now: {signedMoney(gain.value - gain.paid)}.
            </Text>
          </Section>
        ) : null}
        {analysis && !gainers.length && !losers.length ? <Text style={s.muted}>No card has moved by more than 50 cents since the last price update.</Text> : null}
      </View>
    </Sheet>
  );
}
