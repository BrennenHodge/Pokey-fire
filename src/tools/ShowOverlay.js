// Card-show mode: what a stack of cards is worth and what to offer for it, or whether a trade is fair.
// Everything is kept, so closing this page halfway through loses nothing.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { plural } from '../portfolio';
import CardList from '../portfolio/CardList';
import { useScanSession } from '../scan/session';
import { useItems, useSetting } from '../store';
import { money, space, tabular, type } from '../theme';
import { Button, Chip, ChipRow, confirm, EmptyState, FullScreen, IconButton, Panel, Segmented, useStyles } from '../ui';
import { dollars } from '../value/money';
import { buyOffers, OFFER_PERCENTS, stackTotal } from '../value/trade';
import AddSheet from './AddSheet';
import { AmountSheet, OfferSheet } from './AmountSheets';
import LineSheet from './LineSheet';
import { Line, LINE_HEIGHT, SideLine } from './Lines';
import { addLines, editLine, followScans, readShow, scannedCards, tradeSummary } from './showState';

const TABS = [
  { key: 'stack', label: 'Stack', icon: 'layers-outline' },
  { key: 'trade', label: 'Trade', icon: 'swap-horizontal' },
];

// The two sides of a trade: where each keeps its cards, cash and percentage.
const SIDES = [
  { list: 'give', cash: 'giveCash', percent: 'givePercent', label: 'You give' },
  { list: 'get', cash: 'getCash', percent: 'getPercent', label: 'You get' },
];
const TITLES = { stack: 'Add to the stack', give: 'Cards you give', get: 'Cards you get' };
const NO_TRADE = { give: [], get: [], giveCash: 0, getCash: 0, givePercent: 100, getPercent: 100 };

const styles = (c) => ({
  tabs: { paddingHorizontal: space.lg, paddingBottom: space.md },
  list: { paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.md, flexGrow: 1 },
  figures: { flexDirection: 'row', gap: space.lg },
  figure: { flex: 1, minWidth: 0 },
  muted: { ...type.small, color: c.muted },
  big: { ...type.title, fontSize: 32, lineHeight: 38, ...tabular, color: c.text },
  verdict: { ...type.title, fontSize: 30, lineHeight: 36, color: c.text, textAlign: 'center' },
  verdictSub: { ...type.small, ...tabular, color: c.muted, textAlign: 'center' },
  side: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, minHeight: 56 },
  sideName: { ...type.heading, color: c.text },
  sideValue: { ...type.heading, fontSize: 22, lineHeight: 28, ...tabular, color: c.text },
  sideButtons: { flexDirection: 'row', gap: space.sm, padding: space.md },
  offer: { paddingHorizontal: space.md },
  sideButton: { flex: 1, paddingHorizontal: space.sm },
});

// Nobody counts out cents for a big stack.
const cash = (amount) => (amount < 100 ? money(amount) : dollars(amount));

function Figure({ label, value }) {
  const s = useStyles(styles);
  const text = money(value);
  return (
    <View style={s.figure}>
      <Text style={s.muted} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[s.big, text.length > 9 && { fontSize: 26 }]} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

function Stack({ show, onAdd, onLine }) {
  const renderItem = useCallback(
    (line) => (
      <View key={line.id} style={{ flex: 1, minWidth: 0 }}>
        <Line line={line} onPress={() => onLine('stack', line.id)} />
      </View>
    ),
    [onLine],
  );
  return (
    <CardList
      items={show.stack}
      rowHeight={LINE_HEIGHT}
      renderItem={renderItem}
      empty={<EmptyState icon="layers-outline" title="Add up a stack" text="See what it’s worth and what to offer for it." action={<Button icon="add" label="Add cards" onPress={() => onAdd('stack')} />} />}
    />
  );
}

function StackFooter({ show, update, onAdd, onOffer }) {
  const s = useStyles(styles);
  const { total, cards, unpriced } = stackTotal(show.stack);
  const custom = !OFFER_PERCENTS.includes(show.percent);
  return (
    <>
      <View style={s.figures} role="status" aria-live="polite">
        <Figure label={unpriced ? `${plural(cards, 'card')}, ${unpriced} unpriced` : plural(cards, 'card')} value={total} />
        <Figure label={`At ${show.percent}%`} value={(total * show.percent) / 100} />
      </View>
      <ChipRow>
        {buyOffers(total).map((o) => (
          <Chip key={o.percent} label={`${o.percent}%`} sub={cash(o.amount)} style={s.offer} selected={o.percent === show.percent} onPress={() => update({ percent: o.percent })} />
        ))}
        <Chip label="Other" sub={custom ? `${show.percent}%` : 'Any %'} style={s.offer} selected={custom} onPress={onOffer} />
      </ChipRow>
      <Button icon="add" label="Add cards" onPress={() => onAdd('stack')} />
    </>
  );
}

function Trade({ show, summary, onAdd, onLine, onCash, onPercent }) {
  const s = useStyles(styles);
  return (
    <ScrollView contentContainerStyle={s.list}>
      {SIDES.map((side) => (
        <Panel key={side.list} flush>
          <View style={s.side}>
            <Text role="heading" aria-level={2} style={s.sideName}>
              {side.label}
            </Text>
            <Text style={s.sideValue}>{money(summary[side.list])}</Text>
          </View>
          {show[side.list].map((line) => (
            <Line key={line.id} line={line} onPress={() => onLine(side.list, line.id)} />
          ))}
          {show[side.cash] ? <SideLine icon="cash-outline" label="Cash" value={money(show[side.cash])} onPress={() => onCash(side)} /> : null}
          {show[side.list].length ? (
            <SideLine icon="pricetag-outline" label="Cards count for" value={show[side.percent] === 100 ? 'Full value' : `${show[side.percent]}%`} onPress={() => onPercent(side)} />
          ) : null}
          <View style={s.sideButtons}>
            <Button secondary icon="add" label="Cards" onPress={() => onAdd(side.list)} style={s.sideButton} />
            <Button secondary icon="cash-outline" label="Cash" onPress={() => onCash(side)} style={s.sideButton} />
          </View>
        </Panel>
      ))}
    </ScrollView>
  );
}

function TradeFooter({ summary }) {
  const s = useStyles(styles);
  const gap = Math.abs(summary.difference);
  const notes = [summary.even && gap >= 0.01 && `Only ${money(gap)} apart`, summary.unpriced && `${plural(summary.unpriced, 'card')} not counted: no price`];
  const detail = notes.filter(Boolean).join(' · ');
  return (
    <View role="status" aria-live="polite">
      <Text style={s.verdict}>{summary.text}</Text>
      {detail ? <Text style={s.verdictSub}>{detail}</Text> : null}
    </View>
  );
}

/** What's in the scan tray, or was when it's just been emptied. */
function useScanned() {
  const items = useItems();
  const { entries, last } = useScanSession();
  return useMemo(() => {
    const now = scannedCards(entries, items);
    return now.length ? now : scannedCards(last, items);
  }, [entries, last, items]);
}

export default function ShowOverlay({ onClose }) {
  const s = useStyles(styles);
  const [saved, setSaved] = useSetting('show');
  const show = readShow(saved);
  const [sheet, setSheet] = useState(null); // { name, list?, id?, side? }
  const close = () => setSheet(null);

  // `change` is what changes, or a function that makes it from the latest state.
  const update = (change) =>
    setSaved((old) => {
      const now = readShow(old);
      return { ...now, ...(typeof change === 'function' ? change(now) : change) };
    });
  const scanned = useScanned();
  useEffect(() => {
    if (followScans(show, scanned)) update((now) => followScans(now, scanned) ?? {});
  }, [scanned]);
  const edit = (list, change) => update((now) => ({ [list]: change(now[list]) }));

  const stacking = show.tab === 'stack';
  const summary = tradeSummary(show);
  const started = stacking ? show.stack.length > 0 : !summary.empty;
  const line = sheet?.name === 'line' ? show[sheet.list].find((l) => l.id === sheet.id) : null;

  async function startOver() {
    const sure = await confirm({ title: stacking ? 'Clear the stack?' : 'Clear the trade?', message: 'Your collection doesn’t change.', confirmLabel: 'Clear', danger: true });
    if (sure) update(stacking ? { stack: [] } : NO_TRADE);
  }
  // scans: what the list has of what's been scanned, when that's where they're from.
  const add = (added, scans) => update((now) => ({ [sheet.list]: addLines(now[sheet.list], added), ...(scans && { scans: { ...now.scans, [sheet.list]: scans } }) }));
  function removeLine() {
    edit(sheet.list, (lines) => editLine(lines, sheet.id, { quantity: 0 }));
    close();
  }

  const onAdd = (list) => setSheet({ name: 'add', list });
  const onLine = useCallback((list, id) => setSheet({ name: 'line', list, id }), []);
  let footer = <TradeFooter summary={summary} />;
  if (stacking) footer = started ? <StackFooter show={show} update={update} onAdd={onAdd} onOffer={() => setSheet({ name: 'offer' })} /> : null;

  return (
    <FullScreen
      title="Card show"
      onClose={onClose}
      scroll={false}
      right={started ? <IconButton icon="trash-outline" label={stacking ? 'Clear the stack' : 'Clear the trade'} onPress={startOver} /> : null}
      footer={footer}
    >
      <View style={s.tabs}>
        <Segmented label="Card show" options={TABS} value={show.tab} onChange={(tab) => update({ tab })} />
      </View>
      {stacking ? (
        <Stack show={show} onAdd={onAdd} onLine={onLine} />
      ) : (
        <Trade show={show} summary={summary} onAdd={onAdd} onLine={onLine} onCash={(side) => setSheet({ name: 'cash', side })} onPercent={(side) => setSheet({ name: 'percent', side })} />
      )}

      {sheet?.name === 'add' ? <AddSheet title={TITLES[sheet.list]} lines={show[sheet.list]} scanned={scanned} used={show.scans[sheet.list]} onAdd={add} onClose={close} /> : null}
      {line ? <LineSheet line={line} onChange={(change) => edit(sheet.list, change)} onMoved={(id) => setSheet({ ...sheet, id })} onRemove={removeLine} onClose={close} /> : null}
      {sheet?.name === 'offer' ? <OfferSheet title="Another percentage" total={stackTotal(show.stack).total} percent={show.percent} onChange={(percent) => update({ percent })} onClose={close} /> : null}
      {sheet?.name === 'percent' ? (
        <OfferSheet title={`${sheet.side.label}: cards count for`} choices={[70, 80, 90, 100]} percent={show[sheet.side.percent]} onChange={(percent) => update({ [sheet.side.percent]: percent })} onClose={close} />
      ) : null}
      {sheet?.name === 'cash' ? <AmountSheet title={`${sheet.side.label}: cash`} value={show[sheet.side.cash]} onChange={(amount) => update({ [sheet.side.cash]: amount })} onClose={close} /> : null}
    </FullScreen>
  );
}
