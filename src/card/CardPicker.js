import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { briefById } from '../catalogue';
import { usePrices } from '../livePrices';
import { useCardSearch } from '../sets/useCardSearch';
import { radius, space, type, useTheme } from '../theme';
import { Button, CardImage, IconButton, Segmented, Sheet, Skeleton, TextField, useStyles } from '../ui';
import { CardRow, CardRowSkeleton } from './CardRow';

const PICTURE = 136;
const SHOWN = 20;

const styles = (c) => ({
  // Out to the sheet's edges, and back in inside.
  scroller: { flexGrow: 0, marginHorizontal: -20 },
  scrolled: { paddingHorizontal: 20, gap: space.md },
  candidate: { width: PICTURE, gap: space.sm, borderRadius: radius.md },
  name: { ...type.label, color: c.text },
  muted: { ...type.small, lineHeight: 18, color: c.muted },
});

/** Looks up the candidates given only as ids. Null until that's done. */
function useBriefs(candidates) {
  const key = candidates.map((x) => (typeof x === 'string' ? x : x.id)).join('|');
  const [found, setFound] = useState({ key: null, briefs: [] });
  const ready = candidates.every((x) => typeof x !== 'string');
  useEffect(() => {
    if (ready) return undefined;
    let live = true;
    Promise.all(candidates.map((x) => (typeof x === 'string' ? briefById(x).catch(() => null) : x))).then((briefs) => live && setFound({ key, briefs: briefs.filter(Boolean) }));
    return () => {
      live = false;
    };
  }, [key, ready]); // `key` stands for `candidates`, a new list on every render
  if (ready) return candidates;
  return found.key === key ? found.briefs : null;
}

const pictureOf = (card) => card.imageSmall ?? card.image;
const place = (card) => [card.set?.name ?? card.setName, card.number && `#${card.number}`].filter(Boolean).join(' · ');

/** Choosing the right card: the likely ones as big pictures, then a search. */
export function CardPicker({ title = 'Which card is it?', candidates = [], query = '', lang = 'en', onPick, onClose }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const { height } = useWindowDimensions();
  const briefs = useBriefs(candidates);
  const [text, setText] = useState(query);
  const [chosenLang, setLang] = useState(lang === 'ja' ? 'ja' : 'en');
  const search = useCardSearch(text, chosenLang);
  const [shown, setShown] = useState(SHOWN);
  const rows = useMemo(() => search.results.slice(0, shown), [search.results, shown]);
  const prices = usePrices(useMemo(() => [...(briefs || []), ...rows].map((x) => x.id), [briefs, rows]), { delay: 200 });
  const change = (next) => {
    setText(next);
    setShown(SHOWN);
  };

  return (
    <Sheet title={title} onClose={onClose}>
      <View style={{ minHeight: Math.round(height * 0.7), gap: space.lg }}>
        {candidates.length && (!briefs || briefs.length) ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.scroller} contentContainerStyle={s.scrolled}>
            {briefs
              ? briefs.map((card) => (
                  <Pressable key={card.id} role="button" aria-label={`${card.name}, ${place(card)}`} onPress={() => onPick(card)} style={(p) => [s.candidate, p.pressed && { opacity: 0.7 }]}>
                    <CardImage uri={pictureOf(card)} width={PICTURE} name={card.name} eager />
                    <View>
                      <Text numberOfLines={2} style={s.name}>
                        {card.name}
                      </Text>
                      <Text numberOfLines={2} style={s.muted}>
                        {place(card)}
                      </Text>
                    </View>
                  </Pressable>
                ))
              : candidates.map((id) => (
                  <View key={id} style={s.candidate}>
                    <Skeleton width={PICTURE} height={Math.round((PICTURE * 88) / 63)} radius={6} />
                    <Skeleton width="80%" height={14} />
                  </View>
                ))}
          </ScrollView>
        ) : null}

        <View style={{ gap: space.md }}>
          <TextField
            icon="search"
            placeholder="Name, number or set"
            aria-label="Find the card"
            value={text}
            onChangeText={change}
            autoCapitalize="none"
            autoCorrect={false}
            inputMode="search"
            right={text ? <IconButton icon="close-circle" label="Clear" color={c.muted} onPress={() => change('')} style={{ marginRight: -space.md }} /> : null}
          />
          <Segmented
            label="Language"
            options={[
              { key: 'en', label: 'English' },
              { key: 'ja', label: 'Japanese' },
            ]}
            value={search.lang}
            onChange={setLang}
          />
        </View>

        <View>
          {search.error ? (
            <View style={{ gap: space.md, paddingTop: space.sm }}>
              <Text style={[s.muted, { textAlign: 'center' }]}>{search.error}</Text>
              <Button secondary label="Try again" onPress={search.retry} />
            </View>
          ) : search.loading ? (
            [0, 1, 2, 3].map((n) => <CardRowSkeleton key={n} />)
          ) : (
            rows.map((card) => <CardRow key={card.id} card={card} variants={prices.get(card.id)} onPress={onPick} />)
          )}
          {!search.error && !search.loading && search.text && !rows.length ? <Text style={[s.muted, { textAlign: 'center', paddingVertical: space.lg }]}>No cards match. Try just the name, or the other language.</Text> : null}
          {search.total > shown && rows.length ? (
            <Button
              secondary
              label="Show more"
              onPress={() => {
                setShown(shown + SHOWN);
                if (shown + SHOWN > search.results.length) search.more();
              }}
              style={{ marginTop: space.sm }}
            />
          ) : null}
        </View>
      </View>
    </Sheet>
  );
}

export default CardPicker;
