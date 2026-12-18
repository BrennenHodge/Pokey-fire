import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Platform, Text, View } from 'react-native';
import { isJapanese } from '../../shared/search.js';
import { CardRow, CardRowSkeleton } from '../card/CardRow';
import { usePrices } from '../livePrices';
import { useNav } from '../nav';
import { plural } from '../portfolio';
import BrowseSets, { LANGUAGES } from '../sets/BrowseSets';
import { ChosenFilters, FilterButtons, FilterSheets, tooManyText } from '../sets/CardFilters';
import { acrossLanguages, BROWSE_SORTS, filterCount, NO_FILTERS, SEARCH_SORTS } from '../sets/filters';
import { findSets, listProgress, ownedCounts, rememberSearch, suggestSpelling } from '../sets/find';
import { GUTTER, SetRow } from '../sets/pieces';
import { useCardSearch } from '../sets/useCardSearch';
import { AddButton, useQuickAdd } from '../sets/useQuickAdd';
import { useItems, useSetting } from '../store';
import { space, tabular, type, useTheme } from '../theme';
import { Button, EmptyState, IconButton, Segmented, TextField, useOnline, useStyles, useWide } from '../ui';
import { startedSets } from '../value/sets';

const MAX_WIDTH = 760;
const NONE = [];

const styles = (c) => ({
  field: { width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingLeft: GUTTER, paddingRight: GUTTER - 10, paddingTop: space.xs, paddingBottom: space.sm },
  column: { width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center', paddingHorizontal: GUTTER, paddingBottom: space.xxl, flexGrow: 1 },
  bar: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  count: { ...type.small, ...tabular, color: c.muted },
  chosen: { paddingTop: space.xs, paddingBottom: space.sm },
  note: { paddingBottom: space.sm },
  bottom: { borderBottomWidth: 1, borderColor: c.line },
});

export default function SearchScreen() {
  const s = useStyles(styles);
  const { c } = useTheme();
  const wide = useWide();
  const field = useRef(null);
  const [scan] = useSetting('scan');
  const [chosenLang, setLang] = useState(null);
  const lang = chosenLang ?? (scan?.lang === 'ja' ? 'ja' : 'en');
  const [text, setText] = useState('');
  const [recent, setRecent] = useSetting('searches');
  const [filters, setFilters] = useState(NO_FILTERS);
  const [sort, setSort] = useState('found');
  const [sheet, setSheet] = useState(null);
  const items = useItems();
  const counts = useMemo(() => ownedCounts(items), [items]);

  const remember = useCallback((search) => setRecent((list) => rememberSearch(list, search)), [setRecent]);
  const clear = () => {
    setText('');
    field.current?.focus();
  };
  // One letter matches next to nothing; one Japanese character can be a whole word.
  const searching = text.trim().length > 1 || isJapanese(text);
  // Filters work on their own too, on every card.
  const filtering = filterCount(filters) > 0;
  const search = useCardSearch(searching ? text : '', lang, { filters, sort, counts, browse: filtering || sheet === 'filter' });
  const chooseLang = (key) => {
    setLang(key);
    if (key !== lang) setFilters(acrossLanguages);
  };
  const sorts = searching ? SEARCH_SORTS : BROWSE_SORTS;

  return (
    <View style={{ flex: 1 }}>
      <View style={[s.field, wide && { paddingTop: space.lg }]}>
        <TextField
          ref={field}
          icon="search"
          placeholder="Name, number or set"
          aria-label="Search cards and sets"
          value={text}
          onChangeText={setText}
          onSubmitEditing={() => remember(text)}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          inputMode="search"
          returnKeyType="search"
          style={{ flex: 1 }}
          right={text ? <IconButton icon="close-circle" label="Clear search" color={c.muted} onPress={clear} style={{ marginRight: -space.md }} /> : null}
        />
        <FilterButtons filters={filters} sort={sort} sorts={searching || filtering ? sorts : null} disabled={!search.index} onFilter={() => setSheet('filter')} onSort={() => setSheet('sort')} />
      </View>
      {searching || filtering ? (
        <Results search={search} filters={filters} onFilters={setFilters} sort={sort} owned={counts} items={items} onLang={chooseLang} onUse={remember} onSearch={setText} />
      ) : (
        <BrowseSets lang={lang} onLang={chooseLang} recent={recent ?? NONE} onSearch={setText} onClearRecent={() => setRecent([])} />
      )}
      <FilterSheets sheet={sheet} index={search.index} positions={search.matches} filters={filters} onFilters={setFilters} owned={search.owned} sort={sort} sorts={sorts} onSort={setSort} onClose={() => setSheet(null)} />
    </View>
  );
}

// Prices are looked up row by row as rows come into view. The wait skips rows gone by the next keystroke.
const ResultRow = memo(function ResultRow({ card, owned, busy, onOpen, onAdd }) {
  const prices = usePrices([card.id], { delay: 200 });
  const right = useMemo(() => <AddButton card={card} busy={busy} onAdd={onAdd} />, [card, busy, onAdd]);
  return <CardRow card={card} variants={prices.get(card.id)} owned={owned} onPress={onOpen} right={right} />;
});

function Results({ search, filters, onFilters, sort, owned, items, onLang, onUse, onSearch }) {
  const s = useStyles(styles);
  const { open } = useNav();
  const filtering = filterCount(filters) > 0;
  const { lang, results, catalogue } = search;
  const { add, adding, sheet } = useQuickAdd();
  const list = useRef(null);
  // A new search starts from the top.
  useEffect(() => list.current?.scrollToOffset({ offset: 0, animated: false }), [search.text, lang, filters, sort]);

  const sets = useMemo(() => {
    const found = catalogue && !filtering ? findSets(catalogue.sets, search.text, { strict: true, limit: 2 }) : NONE;
    return found.map((set) => {
      const [started] = startedSets([set], items);
      return { set, progress: started && listProgress(started) };
    });
  }, [catalogue, filtering, search.text, items]);

  const openCard = useCallback(
    (card) => {
      onUse(search.text);
      open('card', { cardId: card.id });
    },
    [open, onUse, search.text],
  );
  const openSet = useCallback(
    (set) => {
      onUse(search.text);
      open('set', { setId: set.id, lang });
    },
    [open, onUse, search.text, lang],
  );
  const addCard = useCallback(
    (card) => {
      onUse(search.text);
      add(card);
    },
    [add, onUse, search.text],
  );

  const count = results.length ? plural(search.total, 'card') : '';
  return (
    <>
      <FlatList
        ref={list}
        data={results}
        keyExtractor={(card) => card.id}
        extraData={[owned, adding]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'web' ? 'none' : 'on-drag'}
        initialNumToRender={10}
        maxToRenderPerBatch={20}
        windowSize={9}
        onEndReached={search.more}
        onEndReachedThreshold={1.5}
        contentContainerStyle={s.column}
        ListHeaderComponent={
          <View style={sets.length > 0 && s.bottom}>
            <View style={s.bar}>
              <Text role="status" aria-live="polite" style={s.count}>
                {count}
              </Text>
              <Segmented label="Language" options={LANGUAGES} value={lang} onChange={onLang} style={{ width: 204 }} />
            </View>
            <ChosenFilters index={search.index} filters={filters} onChange={onFilters} style={s.chosen} />
            {search.tooMany ? <Text style={[s.count, s.note]}>{tooManyText}</Text> : null}
            {sets.map(({ set, progress }) => (
              <SetRow key={set.id} set={set} progress={progress} onPress={openSet} />
            ))}
          </View>
        }
        ListEmptyComponent={
          search.loading ? (
            <View>
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <CardRowSkeleton key={n} />
              ))}
            </View>
          ) : (
            <NothingFound search={search} onLang={onLang} onSearch={onSearch} onClearFilters={filtering ? () => onFilters(NO_FILTERS) : null} />
          )
        }
        renderItem={({ item }) => <ResultRow card={item} owned={owned.get(item.id) || 0} busy={adding.has(item.id)} onOpen={openCard} onAdd={addCard} />}
      />
      {sheet}
    </>
  );
}

function NothingFound({ search, onLang, onSearch, onClearFilters }) {
  const { setTab } = useNav();
  const online = useOnline();
  const { text, lang, index, error } = search;
  const suggestion = useMemo(() => (index ? suggestSpelling(index, text) : null), [index, text]);
  if (error) {
    return (
      <EmptyState
        icon="cloud-offline-outline"
        title={online ? 'Search isn’t working' : 'You’re offline'}
        text={online ? error : 'Cards can be searched offline once the list has loaded.'}
        action={<Button secondary label="Try again" onPress={search.retry} />}
      />
    );
  }
  if (onClearFilters) return <EmptyState icon="search" title="No cards match these filters" action={<Button secondary label="Clear filters" onPress={onClearFilters} />} />;
  const other = lang === 'en' ? 'Japanese' : 'English';
  return (
    <EmptyState
      icon="search"
      title={`No ${lang === 'en' ? 'English' : 'Japanese'} cards found`}
      text={suggestion ? null : 'Check the spelling, or try just the name.'}
      action={
        <View style={{ gap: space.sm }}>
          {suggestion ? <Button secondary label={`Search for “${suggestion}”`} onPress={() => onSearch(suggestion)} /> : null}
          {isJapanese(text) ? null : <Button secondary label={`Search ${other} cards`} onPress={() => onLang(lang === 'en' ? 'ja' : 'en')} />}
          <Button secondary icon="scan" label="Scan the card" onPress={() => setTab('scan')} />
        </View>
      }
    />
  );
}
