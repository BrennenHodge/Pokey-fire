import React, { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Image, Pressable, Text, View } from 'react-native';
import { langOfId, useCatalogue } from '../catalogue';
import { totalValue } from '../collection';
import { listPrice, usePriceLookup } from '../livePrices';
import { useNav } from '../nav';
import { plural } from '../portfolio';
import { useItems } from '../store';
import { money, radius, shortDate, space, tabular, type, useTheme } from '../theme';
import { Button, CardImage, EmptyState, FullScreen, Icon, IconButton, Panel, PriceText, Segmented, Skeleton, TextField, useStyles } from '../ui';
import { dollars } from '../value/money';
import { ChosenFilters, FilterButtons, FilterSheets } from './CardFilters';
import { filterCount, findInSet, NO_FILTERS, ONE_SET, SET_SORTS } from './filters';
import { cardAt, inRows, ownedCounts } from './find';
import { columnsFor, GAP, GUTTER, ProgressBar, SetLogo, useColumnWidth } from './pieces';
import { progressLines } from './progress';
import { useNarrowed, useOwnedPositions } from './useNarrowed';
import { AddButton, useQuickAdd } from './useQuickAdd';

const MAX_WIDTH = 960;
const LOGO = { width: 160, height: 60 };

// Owned is what the All, Owned and Missing buttons are for.
const LEAVE_OUT = [...ONE_SET, 'owned'];

const styles = (c) => ({
  find: { flexDirection: 'row', alignItems: 'center', paddingLeft: GUTTER, paddingRight: GUTTER - 10, paddingTop: space.xs, paddingBottom: space.sm, gap: space.xs },
  column: { paddingHorizontal: GUTTER, paddingTop: space.xs, paddingBottom: space.xxl, flexGrow: 1 },
  head: { gap: space.lg, marginBottom: space.lg },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.lg },
  worth: { alignItems: 'flex-end' },
  muted: { ...type.small, color: c.muted },
  caption: { ...type.caption, lineHeight: 17, fontWeight: '500', color: c.muted },
  line: { gap: 6 },
  labels: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space.md },
  label: { ...type.small, fontWeight: '600', color: c.text },
  count: { ...type.small, ...tabular, color: c.text },
  cost: { minHeight: 18, justifyContent: 'center' },
  good: { color: c.good, fontWeight: '600' },
  row: { flexDirection: 'row', gap: GAP, marginBottom: space.sm },
  picture: { borderRadius: radius.sm },
  owned: { position: 'absolute', right: 4, bottom: 4, minHeight: 22, paddingHorizontal: 4, borderRadius: 6, flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: 'rgba(12,14,18,0.82)' },
  ownedText: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: '#ffffff', paddingRight: 2, ...tabular },
  under: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  number: { ...type.caption, ...tabular, fontWeight: '500', color: c.muted },
  price: { fontSize: 13, lineHeight: 17, fontWeight: '700', color: c.text, ...tabular },
});

export default function SetOverlay({ setId, lang = langOfId(setId), onClose }) {
  const { catalogue, index, loading, error, retry } = useCatalogue(lang);
  const set = catalogue?.sets.find((x) => x.id === setId);
  if (set) return <SetPage set={set} index={index} onClose={onClose} />;
  return (
    <FullScreen title="Set" onClose={onClose} maxWidth={MAX_WIDTH}>
      {loading ? (
        <Loading />
      ) : error ? (
        <EmptyState icon="cloud-offline-outline" title="This set couldn’t be loaded" text="Check your connection and try again." action={<Button secondary label="Try again" onPress={retry} />} />
      ) : (
        <EmptyState icon="albums-outline" title="This set isn’t in the list" text="It may be too new. Its cards can still be in your collection." />
      )}
    </FullScreen>
  );
}

function Loading() {
  const [width, onLayout] = useColumnWidth(MAX_WIDTH);
  const { columns, tile } = columnsFor(width + 2 * GUTTER, 128, 3);
  return (
    <View onLayout={onLayout} style={{ gap: space.lg }}>
      <Skeleton height={180} radius={radius.lg} />
      {[0, 1].map((r) => (
        <View key={r} style={{ flexDirection: 'row', gap: GAP }}>
          {Array.from({ length: columns }, (_, n) => (
            <Skeleton key={n} width={tile} height={Math.round((tile * 88) / 63)} radius={6} />
          ))}
        </View>
      ))}
    </View>
  );
}

function SetPage({ set, index, onClose }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const { open } = useNav();
  const items = useItems();
  const list = useRef(null);
  const [width, onLayout] = useColumnWidth(MAX_WIDTH);
  const { columns, tile } = columnsFor(width, 128, 3);
  const [show, setShow] = useState('all');
  const { add, adding, sheet } = useQuickAdd();

  const [text, setText] = useState('');
  const [filters, setFilters] = useState(NO_FILTERS);
  const [sort, setSort] = useState('found');
  const [filterSheet, setFilterSheet] = useState(null);
  const typed = useDeferredValue(text.trim());
  const narrowing = Boolean(typed) || filterCount(filters) > 0;

  const positions = useMemo(() => index.setCards[index.sets.findIndex((x) => x.id === set.id)], [index, set.id]);
  const cards = useMemo(() => positions.map((i) => cardAt(index, i)), [index, positions]);
  const mine = useMemo(() => items.filter((i) => i.setId === set.id), [items, set.id]);
  const owned = useMemo(() => ownedCounts(mine), [mine]);
  const { prices, loading, error, retry } = usePriceLookup(useMemo(() => cards.map((card) => card.id), [cards]));

  const have = useOwnedPositions(index, owned);
  const matches = useMemo(() => findInSet(index, positions, typed), [index, positions, typed]);
  const narrowed = useNarrowed(index, matches, { filters, sort, owned: have });
  const { found } = narrowed;
  const ownedCards = useMemo(() => found.filter((i) => have.has(i)).length, [found, have]);
  const showing = useCallback((positionList) => (show === 'all' ? positionList : positionList.filter((i) => have.has(i) === (show === 'owned'))), [show, have]);
  const rows = useMemo(() => inRows(showing(found).map((i) => cardAt(index, i)), columns), [index, found, showing, columns]);
  const filterable = useMemo(() => showing(matches), [matches, showing]);
  // What's found starts at the top.
  useEffect(() => list.current?.scrollToOffset({ offset: 0, animated: false }), [typed, filters, sort]);
  const clear = () => {
    setText('');
    setFilters(NO_FILTERS);
  };
  const openCard = useCallback((card) => open('card', { cardId: card.id }), [open]);

  return (
    <FullScreen title={set.name} onClose={onClose} scroll={false} maxWidth={MAX_WIDTH}>
      <View style={s.find}>
        <TextField
          icon="search"
          placeholder="Name or number"
          aria-label={`Search ${set.name}`}
          value={text}
          onChangeText={setText}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          enterKeyHint="search"
          style={{ flex: 1 }}
          right={text ? <IconButton icon="close-circle" label="Clear search" color={c.muted} onPress={() => setText('')} style={{ marginRight: -space.md }} /> : null}
        />
        <FilterButtons filters={filters} sort={sort} sorts={SET_SORTS} onFilter={() => setFilterSheet('filter')} onSort={() => setFilterSheet('sort')} />
      </View>
      <FlatList
        ref={list}
        keyboardShouldPersistTaps="handled"
        onLayout={onLayout}
        data={rows}
        keyExtractor={(row) => row[0].id}
        extraData={[owned, prices, adding]}
        initialNumToRender={5}
        maxToRenderPerBatch={4}
        windowSize={11}
        contentContainerStyle={s.column}
        ListHeaderComponent={
          <View style={s.head}>
            {narrowing ? null : <Summary set={set} mine={mine} cards={cards} prices={prices} loading={loading} error={error} retry={retry} />}
            <ChosenFilters index={index} filters={filters} onChange={setFilters} />
            <Segmented
              label="Show"
              value={show}
              onChange={setShow}
              options={[
                { key: 'all', label: `All ${found.length}` },
                { key: 'owned', label: `Owned ${ownedCards}` },
                { key: 'missing', label: `Missing ${found.length - ownedCards}` },
              ]}
            />
          </View>
        }
        ListEmptyComponent={
          narrowed.loading ? (
            <Skeleton height={180} radius={radius.lg} />
          ) : narrowed.error && filters.prices.length ? (
            <EmptyState icon="cloud-offline-outline" title="Prices couldn’t be loaded" action={<Button secondary label="Try again" onPress={narrowed.retry} />} />
          ) : narrowing ? (
            <EmptyState icon="search" title="No cards like that" action={<Button secondary label="Show all cards" onPress={() => (found.length ? setShow('all') : clear())} />} />
          ) : show === 'missing' && cards.length ? (
            <EmptyState icon="checkmark-circle-outline" title="You have every card" />
          ) : show === 'owned' ? (
            <EmptyState icon="albums-outline" title="None yet" text="Cards you add from this set show up here." />
          ) : null
        }
        renderItem={({ item }) => (
          <View style={s.row}>
            {item.map((card) => (
              <CardTile key={card.id} card={card} variants={prices.get(card.id)} owned={owned.get(card.id) || 0} width={tile} busy={adding.has(card.id)} onOpen={openCard} onAdd={add} />
            ))}
          </View>
        )}
      />
      {sheet}
      <FilterSheets
        sheet={filterSheet}
        index={index}
        positions={filterable}
        filters={filters}
        onFilters={setFilters}
        owned={have}
        sort={sort}
        sorts={SET_SORTS}
        onSort={setSort}
        leaveOut={LEAVE_OUT}
        onClose={() => setFilterSheet(null)}
      />
    </FullScreen>
  );
}

function Summary({ set, mine, cards, prices, loading, error, retry }) {
  const s = useStyles(styles);
  const lines = useMemo(() => progressLines(set, mine, cards, prices), [set, mine, cards, prices]);
  const about = [set.series !== 'Japanese' && set.series, shortDate(set.released), plural(cards.length, 'card')].filter(Boolean).join(' · ');
  // A wide logo and a tall one both start at the left edge.
  const [logoWidth, setLogoWidth] = useState(LOGO.width);
  useEffect(() => {
    if (set.logo) Image.getSize(set.logo, (w, h) => h && setLogoWidth(Math.min(LOGO.width, Math.round((LOGO.height * w) / h))), () => {});
  }, [set.logo]);
  const widest = lines.filter((l) => l.cost && !l.complete).at(-1)?.cost;
  const none = widest?.unpriced ? ` ${plural(widest.unpriced, 'card')} without a price ${widest.unpriced === 1 ? 'isn’t' : 'aren’t'} counted.` : '';
  return (
    <Panel>
      <View style={s.top}>
        <SetLogo uri={set.logo} style={{ ...LOGO, width: logoWidth }} fallback={<Text style={[s.muted, { flex: 1 }]}>{about}</Text>} />
        {mine.length ? (
          <View style={s.worth}>
            <Text style={s.caption}>Yours are worth</Text>
            <PriceText value={mine.some((i) => i.price != null) ? totalValue(mine) : null} size={22} />
          </View>
        ) : null}
      </View>
      {set.logo ? <Text style={s.muted}>{about}</Text> : null}
      {lines.map((line) => (
        <View key={line.key} style={s.line}>
          <View style={s.labels}>
            <Text style={s.label}>{line.label}</Text>
            <Text style={s.count}>{`${line.owned} of ${line.total}`}</Text>
          </View>
          <ProgressBar progress={line} label={`${line.label}: ${line.owned} of ${line.total}`} />
          {line.complete || (line.cost && (loading || !line.cost.waiting)) ? (
            <View style={s.cost}>
              <Cost line={line} />
            </View>
          ) : null}
        </View>
      ))}
      {error ? (
        <View style={s.labels}>
          <Text style={[s.caption, { flex: 1 }]}>Some prices couldn’t be loaded.</Text>
          <Pressable role="button" onPress={retry} style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={s.label}>Try again</Text>
          </Pressable>
        </View>
      ) : widest?.asOf && !widest.waiting ? (
        <Text style={s.caption}>{`Estimate: the cheapest printing of each missing card on TCGplayer, ${shortDate(widest.asOf)}.${none}`}</Text>
      ) : null}
    </Panel>
  );
}

function Cost({ line: { complete, cost } }) {
  const s = useStyles(styles);
  if (complete) return <Text style={[s.caption, s.good]}>Complete</Text>;
  if (cost.waiting) return <Skeleton width={140} height={12} />;
  return <Text style={s.caption}>{cost.priced ? `About ${money(cost.total)} to finish` : 'No prices yet'}</Text>;
}

const CardTile = memo(function CardTile({ card, variants, owned, width, busy, onOpen, onAdd }) {
  const s = useStyles(styles);
  const price = listPrice(card, variants);
  const value = price?.value;
  // Four figures and up don't fit with cents.
  const shown = value == null ? null : `${price.estimate ? 'About ' : ''}${value >= (price.estimate ? 10 : 1000) ? dollars(value) : money(value)}`;
  return (
    <View style={{ width }}>
      <Pressable
        role="button"
        aria-label={[card.name, card.number && `number ${card.number}`, owned ? `you have ${owned}` : 'missing', shown].filter(Boolean).join(', ')}
        onPress={() => onOpen(card)}
        style={(p) => [s.picture, p.pressed && { opacity: 0.8 }]}
      >
        <CardImage uri={card.image} width={width} name={card.name} />
        {owned ? (
          <View style={s.owned} pointerEvents="none" aria-hidden>
            <Icon name="checkmark" size={14} color="#ffffff" />
            {owned > 1 ? <Text style={s.ownedText}>{owned}</Text> : null}
          </View>
        ) : null}
      </Pressable>
      <View style={s.under}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={s.number}>
            {card.number ? `#${card.number}` : ''}
          </Text>
          <Text numberOfLines={1} style={s.price}>
            {shown ?? (price ? 'No price' : ' ')}
          </Text>
        </View>
        <AddButton card={card} busy={busy} onAdd={onAdd} />
      </View>
    </View>
  );
});
