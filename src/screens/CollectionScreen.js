import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { cardCount } from '../collection';
import { useNav } from '../nav';
import { plural, portfolioStats } from '../portfolio';
import AlertsSheet, { firedAlerts } from '../portfolio/AlertsSheet';
import { NO_FILTERS } from '../portfolio/arrange';
import CardBrowser, { BROWSER_WIDTH } from '../portfolio/CardBrowser';
import InsightsSheet from '../portfolio/InsightsSheet';
import { ACTIONS_HEIGHT, SelectionActions, SelectionTop } from '../portfolio/SelectionBar';
import { turnOffLink, useShare } from '../portfolio/shareLink';
import ValueHeader from '../portfolio/ValueHeader';
import { refreshMessage } from '../portfolio/worth';
import { collection, getSetting, refreshPrices, setSetting, useAlerts, useItems, useSetting, useValueHistory } from '../store';
import { space, WIDE } from '../theme';
import { Button, confirm, EmptyState, Panel, Row, useToast, useToastRoom } from '../ui';
import { addLines, lineFromItem, readShow } from '../tools/showState';

const PREFS = { view: 'grid', sort: 'value' };
const RAIL = 216;

/** The latest value while `active`; while it isn't, whatever it last was, so a page nobody sees does no work. */
function useWhile(active, value) {
  const [kept, setKept] = useState(value);
  if (active && kept !== value) setKept(value);
  return active ? value : kept;
}

export default function CollectionScreen({ active }) {
  const { open, setTab } = useNav();
  const toast = useToast();
  const window = useWindowDimensions();
  const items = useWhile(active, useItems());
  const history = useValueHistory();
  const fired = firedAlerts(useAlerts());
  const [lastRefresh] = useSetting('lastRefresh');
  const [savedPrefs, savePrefs] = useSetting('collectionView');
  const prefs = { ...PREFS, ...savedPrefs };
  const [filters, setFilters] = useState(NO_FILTERS);
  const [sheet, setSheet] = useState(null);
  const [progress, setProgress] = useState(null);
  const [chosenIds, setChosenIds] = useState(null); // a Set while picking cards
  const list = useRef(null);

  const stats = useMemo(() => portfolioStats(items), [items]);
  const toCheck = useMemo(() => items.filter((i) => i.needsCheck).length, [items]);
  const chosen = useMemo(() => (chosenIds ? items.filter((i) => chosenIds.has(i.id)) : []), [items, chosenIds]);

  // The last card that needed a look has been looked at.
  useEffect(() => {
    if (!toCheck) setFilters((f) => (f.checks.includes('check') ? { ...f, checks: f.checks.filter((k) => k !== 'check') } : f));
  }, [toCheck]);

  useToastRoom(active && chosenIds ? ACTIONS_HEIGHT : null, { aboveTabs: true });

  const refresh = useCallback(async () => {
    setProgress({ done: 0, total: 0 });
    const result = await refreshPrices({ onProgress: setProgress }).catch((e) => ({ updated: 0, failed: 0, total: 1, error: e.message }));
    setProgress(null);
    const { text, tone, retry } = refreshMessage(result);
    toast(text, { tone, action: retry ? { label: 'Try again', onPress: refresh } : undefined });
  }, [toast]);

  const openItem = useCallback((item) => open('card', { itemId: item.id }), [open]);

  const startPicking = useCallback((item) => setChosenIds(new Set(item ? [item.id] : [])), []);
  const stopPicking = useCallback(() => setChosenIds(null), []);
  const togglePick = useCallback((item) => {
    setChosenIds((old) => {
      const next = new Set(old);
      if (!next.delete(item.id)) next.add(item.id);
      return next;
    });
  }, []);
  const isPicked = useCallback((id) => chosenIds?.has(id) ?? false, [chosenIds]);

  async function change(work, message) {
    setChosenIds(null);
    try {
      const { undo } = await work;
      toast(message, { action: { label: 'Undo', onPress: () => undo().catch((e) => toast(e.message, { tone: 'bad' })) } });
    } catch (e) {
      toast(e.message, { tone: 'bad' });
    }
  }

  async function removeChosen() {
    const copies = cardCount(chosen);
    const what = copies === 1 ? 'this card' : `these ${plural(copies, 'card')}`;
    if (copies > 1 && !(await confirm({ title: `Remove ${what}?`, message: 'You can bring them back from Recently removed for 30 days.', confirmLabel: 'Remove', danger: true }))) return;
    change(collection.removeItems(chosen.map((i) => i.id)), `${plural(copies, 'card')} removed`);
  }

  function setCondition(condition) {
    const ungraded = chosen.filter((i) => !i.grade);
    if (!ungraded.length) {
      setChosenIds(null);
      toast('Graded cards have no condition to set');
      return;
    }
    const graded = chosen.length - ungraded.length;
    const left = graded ? `. ${plural(graded, 'graded card')} left as ${graded === 1 ? 'it was' : 'they were'}` : '';
    change(collection.updateItems(ungraded.map((i) => i.id), { condition: condition.key }), `${plural(ungraded.length, 'card')} set to ${condition.label}${left}`);
  }

  async function stackChosen() {
    const show = readShow(getSetting('show'));
    await setSetting('show', { ...show, tab: 'stack', stack: addLines(show.stack, chosen.map((i) => lineFromItem(i, i.quantity))) });
    setChosenIds(null);
    open('show');
  }

  const reached = fired.length > 0 && { key: 'alerts', icon: 'notifications-outline', title: `${plural(fired.length, 'price alert')} reached`, onPress: () => setSheet('alerts') };
  const alertsSheet =
    sheet === 'alerts' && fired.length ? (
      <AlertsSheet
        fired={fired}
        onOpen={(alert) => {
          setSheet(null);
          const own = items.find((i) => i.cardId === alert.cardId && i.variant === alert.variant);
          open('card', own ? { itemId: own.id } : { cardId: alert.cardId });
        }}
        onClose={() => setSheet(null)}
      />
    ) : null;

  if (!items.length) {
    return (
      <>
        <NoCards notice={reached} onScan={() => setTab('scan')} onImport={() => open('import')} onRestore={() => open('backup', { restore: true })} onShow={() => open('show')} />
        {alertsSheet}
      </>
    );
  }

  const notices = [
    toCheck && {
      key: 'check',
      icon: 'eye-outline',
      title: `${plural(toCheck, 'card')} ${toCheck === 1 ? 'needs' : 'need'} a look`,
      onPress: () => {
        setFilters({ ...NO_FILTERS, checks: ['check'] });
        list.current?.toToolbar(true);
      },
    },
    reached,
  ].filter(Boolean);

  const width = Math.min(window.width >= WIDE ? window.width - RAIL : window.width, BROWSER_WIDTH);
  return (
    <View style={{ flex: 1 }}>
      <CardBrowser
        ref={list}
        items={items}
        prefs={prefs}
        setPrefs={(patch) => savePrefs({ ...prefs, ...patch })}
        filters={filters}
        setFilters={setFilters}
        select={{
          on: Boolean(chosenIds),
          has: isPicked,
          start: startPicking,
          toggle: togglePick,
          bar: (shown) => {
            const allChosen = shown.length > 0 && shown.every((i) => chosenIds.has(i.id));
            return <SelectionTop chosen={chosen} allChosen={allChosen} onAll={() => setChosenIds(new Set(allChosen ? [] : shown.map((i) => i.id)))} onDone={stopPicking} />;
          },
        }}
        onOpen={openItem}
        onRefresh={refresh}
        refreshing={Boolean(progress)}
        bottom={chosenIds ? ACTIONS_HEIGHT + space.xl : space.xxl}
        header={
          <ValueHeader
            width={width}
            stats={stats}
            history={history}
            lastRefresh={lastRefresh}
            progress={progress}
            notices={notices}
            onRefresh={refresh}
            onShare={() => open('share')}
            onTool={(key) => (key === 'insights' ? setSheet('insights') : open(key))}
            onOpenCard={(item) => open('spotlight', { itemId: item.id })}
          />
        }
      />
      {chosenIds ? <SelectionActions chosen={chosen} onStack={stackChosen} onCondition={setCondition} onRemove={removeChosen} /> : null}
      {sheet === 'insights' ? <InsightsSheet items={items} history={history} onOpen={openItem} onClose={() => setSheet(null)} /> : null}
      {alertsSheet}
    </View>
  );
}

/** An empty collection. A shared link left behind by the old one can be turned off from here. */
function NoCards({ notice, onScan, onImport, onRestore, onShow }) {
  const toast = useToast();
  const [share] = useShare();
  const [busy, setBusy] = useState(false);

  async function turnOff() {
    setBusy(true);
    try {
      await turnOffLink();
      toast('Your shared link is off');
    } catch (e) {
      toast(e.message, { tone: 'bad', action: { label: 'Try again', onPress: turnOff } });
    }
    setBusy(false);
  }

  return (
    <View style={{ flex: 1 }}>
      {share || notice ? (
        <View style={{ padding: space.lg, paddingBottom: 0, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
          <Panel flush>
            {notice ? <Row icon={notice.icon} title={notice.title} onPress={notice.onPress} /> : null}
            {share ? (
              <Row icon="link-outline" title="Your shared link is still on" sub="People can see the cards you shared." right={<Button secondary label="Turn off" loading={busy} onPress={turnOff} style={{ paddingHorizontal: space.lg }} />} />
            ) : null}
          </Panel>
        </View>
      ) : null}
      <EmptyState
        icon="albums-outline"
        title="No cards yet"
        text="Scan a card and it lands here with its price."
        action={
          <View style={{ gap: space.sm }}>
            <Button icon="scan" label="Scan a card" onPress={onScan} />
            <Button secondary label="Import a list" onPress={onImport} />
            <Button secondary label="Restore my cards" onPress={onRestore} />
            <Button secondary label="Card show" onPress={onShow} />
          </View>
        }
      />
    </View>
  );
}
