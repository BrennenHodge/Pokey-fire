// The page about one card, owned or not.
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { defaultVariant, findVariant, needsChoice } from '../../shared/variants.js';
import { api } from '../api';
import { useCan } from '../billing';
import { itemValue } from '../collection';
import { useNav } from '../nav';
import { alerts, collection, useAlerts, useItems } from '../store';
import { space, tabular, type, worthText } from '../theme';
import { Button, EmptyState, FullScreen, Panel, Row, Skeleton, useOnline, useStyles, useToast, useWide } from '../ui';
import { ProLock } from '../upgrade/ProLock';
import { bestWayToSell } from '../value/sell';
import { AddBar, AddSheet } from './AddBar';
import AlertPanel, { alertSummary } from './AlertPanel';
import { CardName, CardPhoto, PriceHero } from './CardHead';
import { describe, outOfDate, pageState, priceKind, roughly } from './cardPage';
import CardPicker from './CardPicker';
import CopyPanel, { CopyList } from './CopyPanel';
import GradingPanel from './GradingPanel';
import { useAffiliate } from './links';
import { historySummary, PriceHistory } from './PriceChart';
import { Section } from './Section';
import SellPanel from './SellPanel';
import SourcesPanel from './SourcesPanel';
import { Stepper } from './Stepper';
import { useCard, useHistory } from './useCard';
import VariantPicker from './VariantPicker';

const styles = (c) => ({
  page: { gap: space.lg, padding: space.lg, paddingTop: space.md, paddingBottom: space.xl },
  heading: { ...type.label, color: c.text },
  small: { ...type.small, ...tabular, color: c.muted },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  pair: { flexDirection: 'row', gap: space.sm },
  columns: { flex: 1, flexDirection: 'row', minHeight: 0 },
  side: { width: 400, alignItems: 'center', justifyContent: 'center' },
});

// As big as it can be with the name, price, printings and Add button still on the first screen.
const photoWidth = (width, height) => Math.round(Math.max(150, Math.min(width * 0.6, 280, (height - 490) * (63 / 88))));

export default function CardOverlay({ cardId, card, itemId, suggested, onClose }) {
  // "Not this card" turns the page into another card's.
  const [shown, setShown] = useState({ cardId, card, itemId, suggested, turn: 0 });
  return <CardPage key={shown.turn} {...shown} onSwitch={(next) => setShown((was) => ({ ...next, turn: was.turn + 1 }))} onClose={onClose} />;
}

function CardPage({ cardId, card: given, itemId, suggested, onSwitch, onClose }) {
  const s = useStyles(styles);
  const { open } = useNav();
  const toast = useToast();
  const wide = useWide();
  const { width, height } = useWindowDimensions();
  const items = useItems();
  const affiliate = useAffiliate();

  const [opened] = useState(() => items.find((i) => i.id === itemId) || null);
  const id = cardId ?? given?.id ?? opened?.cardId ?? null;
  const copies = useMemo(() => items.filter((i) => (id ? i.cardId === id : i.id === itemId)), [items, id, itemId]);
  const { card, brief, fresh, error, retry } = useCard(id, given, !copies.length);

  const [pick, setPick] = useState(null);
  const [focusId, setFocusId] = useState(itemId ?? null);
  const [adding, setAdding] = useState(false);
  const [wrong, setWrong] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const variants = useMemo(() => card?.prices?.variants ?? [], [card]);
  const scanned = suggested ?? given?.suggestedVariant ?? null;
  const { selected, current, changeable } = pageState({ variants, copies, pick, focusId, suggested: scanned, removed: opened });
  const view = describe(card, brief, current ?? copies[0] ?? opened);
  const history = useHistory(id, selected?.key);
  const cardAlerts = useAlerts().filter((a) => id && a.cardId === id);

  // The last copy of a card that isn't in the catalogue was removed: there's nothing left to show.
  const gone = !id && !copies.length;
  useEffect(() => {
    if (gone) onClose();
  }, [gone, onClose]);

  // What was just fetched is also the newest price of the saved copies, so the totals match this page.
  // Once per fetch: a copy saved afterwards already has these prices.
  useEffect(() => {
    if (fresh && outOfDate(copies, variants)) collection.applyPrices({ [id]: { variants } }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh, variants]);

  // Looking at the card is seeing its alert.
  const unseen = cardAlerts.find((a) => a.firedAt && !a.seenAt)?.id;
  useEffect(() => {
    if (unseen) alerts.markSeen(unseen).catch(() => {});
  }, [unseen]);

  if (gone) return null;
  if (!view.name) return <NothingYet error={error} onRetry={retry} onClose={onClose} photo={photoWidth(width, height)} />;

  const say = (err) => toast(err.message, { tone: 'bad' });
  const undoWith = (undo, after) => ({ action: { label: 'Undo', onPress: () => undo().then(after, say) } });
  const focus = (copyId) => {
    setFocusId(copyId);
    setPick(null);
  };

  async function add({ quantity, condition }) {
    try {
      const result = await collection.addCard(card ?? brief ?? { ...view, ...copies[0], ...opened, id }, selected?.key, { quantity, condition });
      focus(result.itemId);
      toast(quantity > 1 ? `Added ${quantity} copies` : 'Added to your collection', undoWith(result.undo));
      return true;
    } catch (err) {
      say(err);
      return false;
    }
  }
  async function save(patch) {
    try {
      await collection.updateItem(current.id, patch);
      return true;
    } catch (err) {
      say(err);
      return false;
    }
  }
  async function remove() {
    try {
      const { undo } = await collection.removeItem(current.id);
      toast(`Removed ${view.name}`, undoWith(undo));
    } catch (err) {
      say(err);
    }
  }
  async function changePrinting() {
    const before = changeable.id;
    try {
      const result = await collection.changeVariant(before, card, selected.key);
      focus(result.itemId);
      toast(`Changed to ${selected.label}`, undoWith(result.undo, () => focus(before)));
    } catch (err) {
      say(err);
    }
  }
  async function replaceWith(chosen) {
    setWrong(false);
    const before = current.id;
    try {
      // Without a connection it's saved with no price, which the next update fills in.
      const full = await api.card(chosen.id).catch(() => chosen);
      const result = await collection.replaceCard(before, full, defaultVariant(full.prices?.variants)?.key);
      if (!full.prices || needsChoice(full.prices.variants)) await collection.updateItem(result.itemId, { needsCheck: true });
      onSwitch({ cardId: chosen.id, card: full, itemId: result.itemId });
      toast(`Changed to ${chosen.name}`, undoWith(result.undo, () => onSwitch({ cardId: id, itemId: before })));
    } catch (err) {
      say(err);
    }
  }

  const align = wide ? 'left' : 'center';
  const owned = Object.fromEntries(variants.map((v) => [v.key, copies.filter((x) => findVariant([v], x.variant)).reduce((n, x) => n + x.quantity, 0)]));
  const photo = <CardPhoto view={view} width={wide ? Math.round(Math.max(180, Math.min(340, (height - 220) * (63 / 88)))) : photoWidth(width, height)} />;

  return (
    <FullScreen
      title={scrolled && !wide ? view.name : copies.length ? 'Your card' : 'Card'}
      onClose={onClose}
      scroll={false}
      maxWidth={wide ? 1080 : 720}
      footer={<Footer current={current} changeable={changeable} selected={selected} onAdd={add} onChange={changePrinting} onRemove={remove} onFail={say} />}
    >
      <View style={wide ? s.columns : { flex: 1, minHeight: 0 }}>
        {wide ? <View style={s.side}>{photo}</View> : null}
        <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" scrollEventThrottle={64} onScroll={(e) => setScrolled(e.nativeEvent.contentOffset.y > photoWidth(width, height) * 1.5)} contentContainerStyle={s.page}>
          {wide ? null : photo}
          <CardName view={view} align={align} />
          <PriceHero unlisted={Boolean(card) && !variants.length} variant={selected} label={variants.length > 1 ? null : selected?.label} item={current} loading={Boolean(id) && !card && !error} error={error} onRetry={retry} align={align} />
          {variants.length > 1 ? (
            <View style={{ gap: space.sm }}>
              <Text style={s.heading}>{!copies.length && needsChoice(variants) ? 'Which one do you have?' : 'Printing'}</Text>
              <VariantPicker variants={variants} value={selected?.key} onChange={setPick} suggested={scanned} owned={owned} />
            </View>
          ) : null}
          {current?.needsCheck ? (
            <Panel>
              <Text style={s.heading}>{variants.length > 1 ? 'Is this the right card and printing?' : 'Is this the right card?'}</Text>
              <View style={s.pair}>
                <Button secondary label="No" onPress={() => setWrong(true)} style={{ flex: 1 }} />
                <Button secondary label="Yes" onPress={() => save({ needsCheck: false })} style={{ flex: 1 }} />
              </View>
            </Panel>
          ) : null}
          {copies.length > 1 ? <CopyList copies={copies} current={current} onPick={(copy) => focus(copy.id)} /> : null}
          {current ? (
            <CopyPanel key={current.id} item={current} title={copies.length > 1 ? current.variantLabel || 'This copy' : null} card={view} variant={selected} affiliate={affiliate} onSave={save} onAddAnother={id ? () => setAdding(true) : null} onWrongCard={() => setWrong(true)} onRemove={remove} />
          ) : null}
          <Details id={id} view={view} variants={variants} selected={selected} current={current} card={card} history={history} alertList={cardAlerts} affiliate={affiliate} onOpenSet={() => open('set', { setId: view.setId, lang: view.lang })} />
        </ScrollView>
      </View>
      {adding ? <AddSheet label={variants.length > 1 ? selected?.label : null} marketPrice={selected?.price} onAdd={add} onClose={() => setAdding(false)} /> : null}
      {wrong ? <CardPicker title="Which card is it?" candidates={[]} query={[view.name, view.number].filter(Boolean).join(' ')} lang={view.lang} onPick={replaceWith} onClose={() => setWrong(false)} /> : null}
    </FullScreen>
  );
}

/** Before anything at all is known about the card, or when it can't be found. */
function NothingYet({ error, onRetry, onClose, photo }) {
  const online = useOnline();
  const missing = error?.status === 404;
  return (
    <FullScreen title="Card" onClose={onClose}>
      {error ? (
        <EmptyState
          icon={online ? 'alert-circle-outline' : 'cloud-offline-outline'}
          title={missing ? 'We can’t find this card' : online ? 'This card didn’t load' : 'You’re offline'}
          text={missing ? null : online ? error.message : 'Cards you own still open without a connection.'}
          action={missing ? null : <Button label="Try again" onPress={onRetry} />}
        />
      ) : (
        <View style={{ alignItems: 'center', gap: space.lg }}>
          <Skeleton width={photo} height={Math.round(photo * (88 / 63))} radius={12} />
          <Skeleton width={200} height={28} />
          <PriceHero loading align="center" />
        </View>
      )}
    </FullScreen>
  );
}

/** What stays in view at the bottom: how many you have, or adding it. */
function Footer({ current, changeable, selected, onAdd, onChange, onRemove, onFail }) {
  const s = useStyles(styles);
  if (current) {
    return (
      <View style={s.bar}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.heading} numberOfLines={1}>
            In your collection
          </Text>
          <Text style={s.small} numberOfLines={1}>
            {current.price == null ? 'No price yet' : `${worthText(itemValue(current), current.priceEstimate)}${current.quantity > 1 ? ' in all' : ''}`}
          </Text>
        </View>
        <Stepper key={current.id} value={current.quantity} onChange={(n) => collection.setQuantity(current.id, n).catch(onFail)} onRemove={onRemove} />
      </View>
    );
  }
  if (changeable && selected?.key) {
    return (
      <View style={s.pair}>
        <Button secondary label="Change my copy" onPress={onChange} style={{ flex: 1, paddingHorizontal: space.sm }} />
        <Button label="Add this one" onPress={() => onAdd({ quantity: 1, condition: 'NM' })} style={{ flex: 1, paddingHorizontal: space.sm }} />
      </View>
    );
  }
  return <AddBar marketPrice={selected?.price} onAdd={onAdd} />;
}

/** The parts of the page that open when they're wanted. */
function Details({ id, view, variants, selected, current, card, history, alertList, affiliate, onOpenSet }) {
  const canGrade = useCan('grading');
  const grade = current?.grade ?? null;
  const price = current ? current.price : selected?.price;
  const quantity = current?.quantity ?? 1;
  const condition = current?.condition;
  const graded = Boolean(grade);
  const plan = useMemo(() => bestWayToSell({ price, quantity, condition, graded }), [price, quantity, condition, graded]);
  const best = plan.options.find((o) => o.id === plan.best);
  const labels = variants.length > 1 ? Object.fromEntries(variants.map((v) => [v.key, v.label])) : null;
  const guess = !graded && current?.manualPrice == null && priceKind(selected) === 'asking';
  const facts = [card?.illustrator && `Illustrated by ${card.illustrator}`, card?.hp && `${card.hp} HP`].filter(Boolean).join(' · ');
  return (
    <Panel flush>
      {id && selected ? (
        <Section icon="trending-up" title="Price history" summary={historySummary(history)} startOpen={history.points.length > 1}>
          <PriceHistory variant={selected} history={history} />
        </Section>
      ) : null}
      {price > 0 ? (
        <Section icon="cash-outline" title="Best way to sell" summary={guess ? 'Check what it really sells for first' : best ? `Keep about ${roughly(best.net)} · ${best.name}` : 'Better in a bundle'}>
          <SellPanel card={view} variant={selected} grade={grade} quantity={quantity} plan={plan} guess={guess} affiliate={affiliate} />
        </Section>
      ) : null}
      {price > 0 && !graded ? (
        <Section icon="ribbon-outline" title="Worth grading?" summary="What it costs, and what a 10 must sell for">
          {canGrade ? <GradingPanel card={view} variant={selected} raw={price} guess={guess} affiliate={affiliate} /> : <ProLock feature="grading" text="See what grading this card would cost, and what a 10 has to sell for to make it worth it." />}
        </Section>
      ) : null}
      {id && (selected?.key || alertList.length) ? (
        <Section icon="notifications-outline" title="Price alert" summary={alertSummary(alertList)}>
          <AlertPanel cardId={id} card={view} variant={selected} list={alertList} labels={labels} />
        </Section>
      ) : null}
      {selected && !selected.saved ? (
        <Section icon="pricetags-outline" title="Prices by shop" summary={[selected.tcgplayer && 'TCGplayer', selected.cardmarket && 'Cardmarket', 'eBay'].filter(Boolean).join(', ')}>
          <SourcesPanel card={view} variant={selected} grade={grade} affiliate={affiliate} />
        </Section>
      ) : null}
      {card && !variants.length ? (
        <Section icon="pricetags-outline" title="Look it up" summary="TCGplayer, Cardmarket, eBay" startOpen>
          <SourcesPanel card={view} grade={grade} affiliate={affiliate} />
        </Section>
      ) : null}
      {id && view.setId ? <Row icon="albums-outline" title={`See all of ${view.setName}`} sub={facts || null} onPress={onOpenSet} /> : null}
    </Panel>
  );
}
