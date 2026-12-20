// The price of one printing over time. Drag across it, or use the arrow keys, to read any day.
import React, { useMemo, useState } from 'react';
import { PanResponder, Platform, Pressable, Text, View } from 'react-native';
import { useCan } from '../billing';
import { useNav } from '../nav';
import { FREE } from '../pro';
import { money, ORANGE, space, tabular, type, useTheme } from '../theme';
import { Segmented, Skeleton, useStyles } from '../ui';
import { changeText, dayText } from './cardPage';
import { layOut, nearest, pointsIn, RANGES, rangesFor, recent } from './chart';
import { ChartLine } from './ChartLine';

const HEIGHT = 168;
const AXIS = 56;
const DOT = 10;

const styles = (c) => ({
  readout: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: space.sm },
  price: { ...type.title, fontSize: 24, lineHeight: 30, color: c.text },
  small: { ...type.small, ...tabular, color: c.muted },
  plot: { height: HEIGHT, userSelect: 'none', touchAction: 'pan-y', cursor: 'crosshair' },
  grid: { position: 'absolute', left: 0, height: 1, backgroundColor: c.line },
  tick: { ...type.caption, ...tabular, fontWeight: '500', position: 'absolute', right: 0, width: AXIS - space.sm, textAlign: 'right', color: c.muted },
  dates: { flexDirection: 'row', justifyContent: 'space-between', paddingRight: AXIS, marginTop: space.xs },
  date: { ...type.caption, fontWeight: '500', color: c.muted },
  hair: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: c.field },
  dot: { position: 'absolute', width: DOT + 4, height: DOT + 4, borderRadius: DOT, borderWidth: 2, borderColor: c.panel, backgroundColor: ORANGE },
  listButton: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  listButtonText: { ...type.small, fontWeight: '600', color: c.text, textDecorationLine: 'underline' },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderTopWidth: 1, borderColor: c.line },
});

const tickText = (price, top) => (top >= 10000 ? `$${(price / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })}K` : top >= 20 ? `$${Math.round(price).toLocaleString('en-US')}` : money(price));

export default function PriceChart({ points }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const { open } = useNav();
  const full = useCan('history'); // without Pro, the past month
  const [wanted, setWanted] = useState('3M');
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState(null); // the dot under the finger, or null
  const [listed, setListed] = useState(false);

  const ranges = rangesFor(points);
  const allowed = full ? ranges : ranges.filter((r) => r.days <= FREE.historyDays);
  const range = allowed.find((r) => r.key === wanted) || allowed.at(-1) || RANGES[0];
  const shown = useMemo(() => pointsIn(points, range.days), [points, range.days]);
  const plotWidth = Math.max(0, width - AXIS);
  const plot = useMemo(() => layOut(shown, { width: plotWidth || 1, height: HEIGHT }), [shown, plotWidth]);
  const last = plot.dots.length - 1;
  const index = at == null ? last : Math.min(at, last);
  const dot = plot.dots[index];
  const first = plot.dots[0];
  const change = dot.price - first.price;
  const floor = plot.lines[0].y;
  const top = plot.lines.at(-1).price;

  const scrub = useMemo(() => {
    const read = (e) => {
      const { nativeEvent } = e;
      setAt(nearest(plot.dots, nativeEvent.offsetX ?? nativeEvent.locationX));
    };
    if (Platform.OS === 'web') return { onPointerDown: read, onPointerMove: read, onPointerLeave: () => setAt(null), onPointerUp: (e) => e.nativeEvent.pointerType !== 'mouse' && setAt(null), onPointerCancel: () => setAt(null) };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      // Up and down still scrolls the page.
      onPanResponderTerminationRequest: (_, g) => Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderGrant: read,
      onPanResponderMove: read,
      onPanResponderRelease: () => setAt(null),
      onPanResponderTerminate: () => setAt(null),
    }).panHandlers;
  }, [plot]);

  function onKeyDown(e) {
    const to = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: last }[e.nativeEvent?.key ?? e.key];
    if (to == null) return;
    e.preventDefault();
    setAt(Math.min(last, Math.max(0, to)));
  }

  return (
    <View style={{ gap: space.md }}>
      <View>
        <View style={s.readout}>
          <Text style={s.price}>{money(dot.price)}</Text>
          <Text style={s.small}>{dayText(dot.date)}</Text>
        </View>
        <Text style={s.small}>
          {Math.abs(change) < 0.005 ? 'No change' : <Text style={{ color: change > 0 ? c.good : c.bad, fontWeight: '600' }}>{`${change > 0 ? 'Up' : 'Down'} ${changeText({ amount: change, percent: first.price ? Math.round((change / first.price) * 100) : null })}`}</Text>}
          {` since ${dayText(first.date)}`}
        </Text>
      </View>
      {ranges.length > 1 ? (
        <Segmented
          label="How far back"
          options={full ? ranges : ranges.map((r) => (allowed.includes(r) ? r : { ...r, icon: 'lock-closed-outline' }))}
          value={range.key}
          onChange={(key) => {
            if (!allowed.some((r) => r.key === key)) {
              open('pro', { feature: 'history' });
              return;
            }
            setAt(null);
            setWanted(key);
          }}
        />
      ) : null}
      <View>
        <View
          role="slider"
          tabIndex={0}
          aria-label={`Price over the ${range.words}`}
          aria-valuemin={0}
          aria-valuemax={last}
          aria-valuenow={index}
          aria-valuetext={`${dayText(dot.date)}, ${money(dot.price)}`}
          onKeyDown={onKeyDown}
          onBlur={() => setAt(null)}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          style={s.plot}
          {...scrub}
        >
          {/* Nothing inside takes the pointer, so its position is always measured from the plot. */}
          <View pointerEvents="none" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}>
            {plot.lines.map((l) => (
              <React.Fragment key={l.price}>
                <View style={[s.grid, { top: l.y, right: AXIS }]} />
                <Text style={[s.tick, { top: l.y - 8 }]}>{tickText(l.price, top)}</Text>
              </React.Fragment>
            ))}
            {plotWidth ? (
              <>
                <ChartLine dots={plot.dots} width={plotWidth} height={HEIGHT} floor={floor} color={ORANGE} />
                {at == null ? null : <View style={[s.hair, { left: dot.x }]} />}
                <View style={[s.dot, { left: dot.x - DOT / 2 - 2, top: dot.y - DOT / 2 - 2 }]} />
              </>
            ) : null}
          </View>
        </View>
        <View style={s.dates}>
          <Text style={s.date}>{dayText(first.date)}</Text>
          <Text style={s.date}>{dayText(plot.dots[last].date)}</Text>
        </View>
      </View>
      <Pressable role="button" aria-expanded={listed} onPress={() => setListed(!listed)} style={s.listButton}>
        <Text style={s.listButtonText}>{listed ? 'Hide the list' : 'Show as a list'}</Text>
      </Pressable>
      {listed ? (
        <View role="list">
          {(full ? points : recent(points, FREE.historyDays)).slice(-60).reverse().map(([date, price]) => (
            <View key={date} role="listitem" style={s.row}>
              <Text style={s.small}>{dayText(date)}</Text>
              <Text style={[s.small, { color: c.text }]}>{money(price)}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function historySummary(history) {
  if (history.loading) return 'Loading';
  const [first, second] = history.points;
  return first ? `${second ? 'Since' : 'Starts'} ${dayText(first[0])}` : 'None yet';
}

/** The chart, or, until there are two prices to join up, an honest note and Cardmarket's averages. */
export function PriceHistory({ variant, history }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  if (history.loading) return <Skeleton height={HEIGHT} radius={12} />;
  if (history.points.length > 1) return <PriceChart key={variant?.key} points={history.points} />;
  const euro = variant?.cardmarket;
  const averages = euro
    ? [['Cardmarket trend', euro.trend], ['7-day average', euro.avg7], ['30-day average', euro.avg30]].filter(([, value]) => value != null)
    : [];
  return (
    <View style={{ gap: space.md }}>
      <Text style={[s.small, { color: c.text }]}>{historyNote(variant, history)}</Text>
      {averages.length ? (
        <View>
          {averages.map(([label, value]) => (
            <View key={label} style={s.row}>
              <Text style={s.small}>{label}</Text>
              <Text style={[s.small, { color: c.text, fontWeight: '600' }]}>{money(value, euro.currency)}</Text>
            </View>
          ))}
          <Text style={[s.small, { marginTop: space.sm }]}>{`In euros, from Cardmarket${dayText(euro.asOf) ? ` · ${dayText(euro.asOf)}` : ''}`}</Text>
        </View>
      ) : null}
    </View>
  );
}

function historyNote(variant, { points, failed }) {
  if (points.length) return `Price history starts ${dayText(points[0][0])}. The chart appears when the price has been checked on two days.`;
  if (failed) return 'Price history didn’t load.';
  if (!variant?.key?.startsWith('tp-')) return 'There’s no price history for this printing.';
  return 'No price history yet. Prices are saved once a day from now on.';
}
