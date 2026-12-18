import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, Platform, Pressable, Text, View } from 'react-native';
import { useCatalogue } from '../catalogue';
import { useNav } from '../nav';
import { useItems } from '../store';
import { space, type } from '../theme';
import { Button, Chip, ChipRow, EmptyState, Segmented, Skeleton, useStyles } from '../ui';
import { startedSets } from '../value/sets';
import { groupSets, inRows, listProgress } from './find';
import { columnsFor, GAP, GUTTER, SetRow, SetTile, SetTileSkeleton, useColumnWidth } from './pieces';

const MAX_WIDTH = 760;
const SHOWN_STARTED = 3;

export const LANGUAGES = [
  { key: 'en', label: 'English' },
  { key: 'ja', label: 'Japanese' },
];

const styles = (c) => ({
  column: { width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center', paddingHorizontal: GUTTER, paddingBottom: space.xxl },
  section: { gap: space.sm, marginBottom: space.lg },
  head: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heading: { ...type.heading, color: c.text },
  link: { minHeight: 44, justifyContent: 'center', paddingLeft: space.md },
  linkText: { ...type.label, color: c.accentText },
  group: { ...type.label, color: c.muted, paddingTop: space.md, paddingBottom: space.sm },
  tiles: { flexDirection: 'row', gap: GAP, marginBottom: GAP },
});

function Section({ title, link, onLink, tight, children }) {
  const s = useStyles(styles);
  return (
    <View style={[s.section, tight && { gap: 0 }]}>
      <View style={s.head}>
        <Text role="heading" aria-level={2} style={s.heading}>
          {title}
        </Text>
        {link ? (
          <Pressable role="button" dataSet={{ inset: '' }} onPress={onLink} style={s.link}>
            <Text style={s.linkText}>{link}</Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** The Search tab before anything is typed: recent searches, the sets you've started, then every set. */
export default function BrowseSets({ lang, onLang, recent, onSearch, onClearRecent }) {
  const s = useStyles(styles);
  const { open } = useNav();
  const items = useItems();
  const { catalogue, error, retry } = useCatalogue(lang);
  const [width, onLayout] = useColumnWidth(MAX_WIDTH);
  const { columns, tile } = columnsFor(width, 160, 2);
  const logos = useMemo(() => Boolean(catalogue?.sets.some((set) => set.logo)), [catalogue]);
  const [chosen, setChosen] = useState({ lang, group: null });
  const only = chosen.lang === lang ? chosen.group : null;

  const groups = useMemo(() => (catalogue ? groupSets(catalogue) : []), [catalogue]);
  const started = useMemo(() => (catalogue ? startedSets(catalogue.sets, items) : []), [catalogue, items]);
  const progress = useMemo(() => new Map(started.map((row) => [row.set.id, listProgress(row)])), [started]);
  const rows = useMemo(
    () =>
      groups
        .filter(({ title }) => !only || title === only)
        .flatMap(({ title, sets }) => [{ key: title, title }, ...inRows(sets, columns).map((list) => ({ key: list[0].id, list }))]),
    [groups, only, columns],
  );
  const openSet = useCallback((set) => open('set', { setId: set.id, lang }), [open, lang]);

  const header = (
    <>
      {recent.length ? (
        <Section title="Recent" link="Clear" onLink={onClearRecent}>
          <ChipRow>
            {recent.map((text) => (
              <Chip key={text} label={text} onPress={() => onSearch(text)} />
            ))}
          </ChipRow>
        </Section>
      ) : null}
      {started.length ? (
        <Section tight title="Your sets" link={started.length > SHOWN_STARTED ? `See all ${started.length}` : null} onLink={() => open('sets')}>
          <View>
            {started.slice(0, SHOWN_STARTED).map(({ set }) => (
              <SetRow key={set.id} set={set} progress={progress.get(set.id)} onPress={openSet} />
            ))}
          </View>
        </Section>
      ) : null}
      <View style={[s.section, { marginBottom: 0, gap: space.md }]}>
        <View style={s.head}>
          <Text role="heading" aria-level={2} style={s.heading}>
            All sets
          </Text>
          <Segmented label="Language" options={LANGUAGES} value={lang} onChange={onLang} style={{ width: 204 }} />
        </View>
        {groups.length ? (
          <ChipRow>
            {[null, ...groups.map((g) => g.title)].map((title) => (
              <Chip key={title ?? 'all'} label={title ?? 'All'} selected={only === title} onPress={() => setChosen({ lang, group: title })} />
            ))}
          </ChipRow>
        ) : null}
      </View>
      {catalogue || error ? null : (
        <View style={{ paddingTop: space.md }}>
          <Skeleton height={44} radius={12} style={{ marginBottom: 44 }} />
          {[0, 1, 2, 3].map((r) => (
            <View key={r} style={s.tiles}>
              {Array.from({ length: columns }, (_, n) => (
                <SetTileSkeleton key={n} width={tile} />
              ))}
            </View>
          ))}
        </View>
      )}
      {error && !catalogue ? <EmptyState icon="cloud-offline-outline" title="Sets couldn’t be loaded" text="Check your connection and try again." action={<Button secondary label="Try again" onPress={retry} />} /> : null}
    </>
  );

  return (
    <FlatList
      onLayout={onLayout}
      data={rows}
      keyExtractor={(row) => row.key}
      extraData={progress}
      ListHeaderComponent={header}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode={Platform.OS === 'web' ? 'none' : 'on-drag'}
      initialNumToRender={10}
      windowSize={9}
      contentContainerStyle={s.column}
      renderItem={({ item }) =>
        item.title ? (
          <Text role="heading" aria-level={3} style={s.group}>
            {item.title}
          </Text>
        ) : (
          <View style={s.tiles}>
            {item.list.map((set) => (
              <SetTile key={set.id} set={set} progress={progress.get(set.id)} width={tile} logos={logos} onPress={openSet} />
            ))}
          </View>
        )
      }
    />
  );
}
