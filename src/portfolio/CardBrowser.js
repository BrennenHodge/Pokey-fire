// Every card in a collection: search it, sort it, filter it, as pictures or as a list. Your own
// collection and shared pages are both this, under their own header.
import React, { useCallback, useDeferredValue, useMemo, useRef, useState } from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import { cardCount, totalValue } from '../collection';
import { plural } from '../portfolio';
import { money, space, type, useTheme } from '../theme';
import { Button, EmptyState, IconButton, TextField, useStyles } from '../ui';
import { arrange, filterCount, NO_FILTERS, sortOf, SORTS } from './arrange';
import { FilterSheet, SortSheet } from './ArrangeSheets';
import { GridCard, gridRow, LIST_ROW, ListCard } from './CardCells';
import CardList from './CardList';

const GUTTER = 16;
const GAP = 12;
export const BROWSER_WIDTH = 1120;

const styles = (c) => ({
  bar: { backgroundColor: c.bg, paddingHorizontal: GUTTER, paddingTop: space.sm, paddingBottom: space.xs },
  tools: { flexDirection: 'row', alignItems: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: space.sm },
  count: { ...type.small, color: c.muted, flex: 1 },
  text: { minHeight: 44, justifyContent: 'center', paddingHorizontal: space.sm, marginRight: -space.sm },
  textLabel: { ...type.small, fontWeight: '600', color: c.text },
});

export function TextButton({ label, onPress }) {
  const s = useStyles(styles);
  return (
    <Pressable role="button" onPress={onPress} style={(p) => [s.text, p.pressed && { opacity: 0.6 }]}>
      <Text style={s.textLabel}>{label}</Text>
    </Pressable>
  );
}

/** How many columns of cards fit a page this wide. */
function columnsFor(width) {
  if (width < 340) return 2;
  if (width < 520) return 3;
  return Math.min(7, Math.floor((width + GAP) / 150));
}

/**
 * prefs: { view: 'grid'|'list', sort }, setPrefs(patch). select: { on, has(id), start(item?), toggle(item), bar } turns
 * on picking cards; `bar` replaces the toolbar meanwhile. ref: see CardList.
 */
export default function CardBrowser({ ref, items, prefs, setPrefs, filters = NO_FILTERS, setFilters, select, onOpen, header, footer, refreshing, onRefresh, bottom }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const [query, setQuery] = useState('');
  const [sheet, setSheet] = useState(null);
  const list = useRef(null);
  const calmQuery = useDeferredValue(query);

  const { view, sort } = prefs;
  const shown = useMemo(() => arrange(items, { query: calmQuery, sort, filters }), [items, calmQuery, sort, filters]);
  const narrowed = Boolean(calmQuery.trim()) || filterCount(filters) > 0;
  const total = useMemo(() => cardCount(items), [items]);
  const found = useMemo(() => (narrowed ? { cards: cardCount(shown), value: totalValue(shown) } : null), [narrowed, shown]);

  const contentWidth = Math.min(width || windowWidth, BROWSER_WIDTH) - GUTTER * 2;
  const grid = view !== 'list';
  const columns = grid ? columnsFor(contentWidth) : 1;
  const cardWidth = Math.floor((contentWidth - GAP * (columns - 1)) / columns);
  const showChange = sort === 'change';

  // While picking, a tap picks. Holding a card starts picking.
  const picking = select?.on ?? false;
  const { has, start, toggle } = select ?? {};
  const onPress = picking ? toggle : onOpen;
  const onLongPress = picking ? undefined : start;
  const renderItem = useCallback(
    (item) => {
      const pick = { selecting: picking, selected: picking && has(item.id), onPress, onLongPress };
      return grid ? <GridCard key={item.id} item={item} width={cardWidth} showChange={showChange} {...pick} /> : <ListCard key={item.id} item={item} {...pick} />;
    },
    [grid, cardWidth, showChange, picking, has, onPress, onLongPress],
  );

  function change(patch) {
    setPrefs(patch);
    list.current?.toToolbar();
  }
  const clear = () => {
    setQuery('');
    setFilters?.(NO_FILTERS);
  };

  const filtersOn = filterCount(filters);
  const toolbar = (
    <View style={s.bar}>
      {picking ? (
        select.bar(shown)
      ) : (
        <>
          <View style={s.tools}>
            <TextField
              icon="search"
              placeholder={`Search ${plural(total, 'card')}`}
              aria-label="Search these cards"
              value={query}
              onChangeText={setQuery}
              onFocus={() => list.current?.toToolbar(true)}
              autoCorrect={false}
              autoCapitalize="none"
              enterKeyHint="search"
              style={{ flex: 1, marginRight: space.xs }}
              right={query ? <IconButton icon="close-circle" label="Clear search" color={c.muted} onPress={() => setQuery('')} style={{ marginRight: -12 }} /> : null}
            />
            {setFilters ? (
              <IconButton icon="options-outline" label={filtersOn ? `Filter, ${filtersOn} on` : 'Filter'} badge={filtersOn} onPress={() => setSheet('filter')} />
            ) : null}
            <IconButton icon="swap-vertical" label={`Sort, now ${sortOf(sort).said}`} onPress={() => setSheet('sort')} />
            <IconButton icon={grid ? 'list' : 'grid-outline'} label={grid ? 'Show as a list' : 'Show as pictures'} onPress={() => change({ view: grid ? 'list' : 'grid' })} style={{ marginRight: -8 }} />
          </View>
          <View style={s.line}>
            <Text style={s.count} role="status" aria-live="polite" numberOfLines={1}>
              {found ? `${plural(found.cards, 'card')} · ${money(found.value)}` : `${plural(total, 'card')} ${sortOf(sort).said}`}
            </Text>
            {narrowed ? <TextButton label="Show all" onPress={clear} /> : null}
            {select && shown.length ? <TextButton label="Select" onPress={() => start()} /> : null}
          </View>
        </>
      )}
    </View>
  );

  return (
    <View style={{ flex: 1 }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <CardList
        ref={(handle) => {
          list.current = handle;
          if (ref) ref.current = handle;
        }}
        items={shown}
        fill={narrowed}
        columns={columns}
        rowHeight={grid ? gridRow(cardWidth) : LIST_ROW}
        gap={GAP}
        gutter={grid ? GUTTER : 0}
        maxWidth={BROWSER_WIDTH}
        renderItem={renderItem}
        header={header}
        toolbar={toolbar}
        footer={footer}
        refreshing={refreshing}
        onRefresh={onRefresh}
        bottom={bottom}
        empty={<EmptyState icon="search" title="No cards like that" action={<Button secondary label="Show all cards" onPress={clear} />} />}
      />
      {sheet === 'sort' ? <SortSheet value={sort} options={select ? SORTS : SORTS.filter((o) => o.key !== 'change' && o.key !== 'newest')} onChange={(key) => change({ sort: key })} onClose={() => setSheet(null)} /> : null}
      {sheet === 'filter' ? <FilterSheet items={items} query={calmQuery} filters={filters} onChange={setFilters} onClose={() => setSheet(null)} /> : null}
    </View>
  );
}
