import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, Platform, View } from 'react-native';
import { isJapanese } from '../../shared/search.js';
import { langOfId, useCatalogue } from '../catalogue';
import { useNav } from '../nav';
import { useItems } from '../store';
import { space, useTheme } from '../theme';
import { Button, EmptyState, FullScreen, IconButton, Skeleton, TextField } from '../ui';
import { startedSets } from '../value/sets';
import { findSets, listProgress } from './find';
import { GUTTER, SetRow } from './pieces';

const NONE = [];

/** The sets you've started, closest to complete first, and any other set by name. */
export default function SetsOverlay({ onClose }) {
  const { c } = useTheme();
  const { open, setTab } = useNav();
  const items = useItems();
  const [text, setText] = useState('');
  const typed = text.trim();
  const english = useCatalogue('en');
  const japanese = useCatalogue('ja', { enabled: isJapanese(typed) || items.some((i) => i.lang === 'ja') });
  const catalogues = useMemo(() => [english.catalogue, japanese.catalogue].filter(Boolean), [english.catalogue, japanese.catalogue]);
  const started = useMemo(
    () => catalogues.flatMap(({ sets }) => startedSets(sets, items)).sort((a, b) => b.numbered.percent - a.numbered.percent || b.all.owned - a.all.owned),
    [catalogues, items],
  );
  const rows = useMemo(() => {
    if (!typed) return started.map((row) => ({ set: row.set, progress: listProgress(row) }));
    const progress = new Map(started.map((row) => [row.set.id, listProgress(row)]));
    return findSets(catalogues.flatMap(({ sets }) => sets), typed).map((set) => ({ set, progress: progress.get(set.id) }));
  }, [typed, started, catalogues]);
  const openSet = useCallback((set) => open('set', { setId: set.id, lang: langOfId(set.id) }), [open]);

  const loading = english.loading || japanese.loading;
  const error = english.error || japanese.error;
  let empty = null;
  if (loading) {
    empty = (
      <View style={{ gap: space.md }}>
        {[0, 1, 2, 3].map((n) => (
          <Skeleton key={n} height={52} radius={12} />
        ))}
      </View>
    );
  } else if (error) {
    empty = (
      <EmptyState
        icon="cloud-offline-outline"
        title="Sets couldn’t be loaded"
        text="Check your connection and try again."
        action={
          <Button
            secondary
            label="Try again"
            onPress={() => {
              if (english.error) english.retry();
              if (japanese.error) japanese.retry();
            }}
          />
        }
      />
    );
  } else if (typed) {
    empty = <EmptyState icon="search" title="No sets match" text="Try the set’s name or the code printed on its cards." />;
  } else {
    empty = <EmptyState icon="albums-outline" title="No sets started yet" text="Add a card and its set shows up here." action={<Button icon="scan" label="Scan a card" onPress={() => setTab('scan')} />} />;
  }

  return (
    <FullScreen title="Your sets" onClose={onClose} scroll={false}>
      <View style={{ paddingHorizontal: GUTTER, paddingBottom: space.sm }}>
        <TextField
          icon="search"
          placeholder="Find a set"
          value={text}
          onChangeText={setText}
          autoCapitalize="none"
          autoCorrect={false}
          inputMode="search"
          right={text ? <IconButton icon="close-circle" label="Clear" color={c.muted} onPress={() => setText('')} style={{ marginRight: -space.md }} /> : null}
        />
      </View>
      <FlatList
        data={loading && !typed ? NONE : rows}
        keyExtractor={(row) => row.set.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'web' ? 'none' : 'on-drag'}
        initialNumToRender={12}
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: GUTTER, paddingTop: space.sm, paddingBottom: space.xxl }}
        renderItem={({ item }) => <SetRow set={item.set} progress={item.progress} onPress={openSet} />}
        ListEmptyComponent={empty}
      />
    </FullScreen>
  );
}
