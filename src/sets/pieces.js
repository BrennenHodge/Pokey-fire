// The parts the Search tab and the set pages share.
import React, { memo, useCallback, useState } from 'react';
import { Image, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { plural } from '../portfolio';
import { ORANGE, radius, space, tabular, type, useTheme } from '../theme';
import { Icon, Skeleton, useStyles } from '../ui';

export const GUTTER = space.lg;
export const GAP = 10;
const ROW_HEIGHT = 64;
const TILE_HEIGHT = 132;
const PLAIN_TILE_HEIGHT = 92; // without logos

const styles = (c) => ({
  track: { height: 6, borderRadius: 3, backgroundColor: c.soft, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: ORANGE },
  full: { backgroundColor: c.good },
  row: { height: ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: space.md, borderRadius: radius.md },
  pressed: { backgroundColor: c.soft },
  rowLogo: { width: 72, height: 40 },
  rowText: { flex: 1, minWidth: 0, gap: 6 },
  line: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
  name: { ...type.label, color: c.text, flexShrink: 1 },
  about: { ...type.small, lineHeight: 18, color: c.muted, marginTop: -4 },
  count: { ...type.small, ...tabular, color: c.muted, marginLeft: 'auto' },
  tile: { height: TILE_HEIGHT, padding: space.md, gap: 6, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line, backgroundColor: c.panel },
  plain: { height: PLAIN_TILE_HEIGHT },
  art: { flex: 1, minHeight: 0, justifyContent: 'center', alignItems: 'center' },
  bare: { ...type.label, lineHeight: 19, color: c.text, textAlign: 'center', textWrap: 'balance' },
  caption: { ...type.caption, ...tabular, fontWeight: '500', color: c.muted, textAlign: 'center' },
  code: { ...type.caption, color: c.text, textAlign: 'center' },
  blank: { borderRadius: radius.sm, backgroundColor: c.soft, alignItems: 'center', justifyContent: 'center' },
});

/** [width, onLayout]: how wide a page's column is, gutters included. */
export function useColumnWidth(max) {
  const screen = useWindowDimensions().width;
  const [width, setWidth] = useState(screen);
  const onLayout = useCallback((e) => setWidth(e.nativeEvent.layout.width), []);
  return [Math.min(max, width), onLayout];
}

/** How many tiles of at least `least` px fit in a column, and how wide each is. */
export function columnsFor(width, least, atLeast) {
  const inside = width - 2 * GUTTER;
  const columns = Math.max(atLeast, Math.floor((inside + GAP) / (least + GAP)));
  return { columns, tile: Math.floor((inside - GAP * (columns - 1)) / columns) };
}

export function ProgressBar({ progress: { owned, percent }, label }) {
  const s = useStyles(styles);
  // Something owned always shows.
  const width = owned > 0 ? Math.max(2, percent) : 0;
  return (
    <View role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} style={s.track}>
      <View style={[s.fill, percent >= 100 && s.full, { width: `${width}%` }]} />
    </View>
  );
}

/** A set's logo, or `fallback` when it has none or it can't be loaded. Decorative: its name is always nearby. */
export function SetLogo({ uri, style, fallback = null }) {
  const [failed, setFailed] = useState(null);
  if (!uri || failed === uri) return fallback;
  return <Image source={{ uri }} alt="" resizeMode="contain" onError={() => setFailed(uri)} style={style} />;
}

const cardsIn = (set) => Math.max(set.totalAll || 0, set.total || 0);

/** "Sep 2023 · 207 cards", or how far along the owner is. */
function aboutSet(set, progress) {
  const date = set.released;
  const month = date && new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  return [month, progress ? `${progress.owned} of ${progress.total}` : plural(cardsIn(set), 'card')].filter(Boolean).join(' · ');
}

/** A set in a list. `progress` (see listProgress) is how far along the owner is, if they've started it. */
export const SetRow = memo(function SetRow({ set, progress, onPress }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  return (
    <Pressable role="button" aria-label={`${set.name}, ${aboutSet(set, progress)}`} onPress={() => onPress(set)} style={(p) => [s.row, p.pressed && s.pressed]}>
      <SetLogo
        uri={set.logo}
        style={s.rowLogo}
        fallback={
          <View style={[s.rowLogo, s.blank]}>
            {set.code ? (
              <Text numberOfLines={1} style={s.code}>
                {set.code}
              </Text>
            ) : (
              <Icon name="albums-outline" size={18} color={c.muted} />
            )}
          </View>
        }
      />
      <View style={s.rowText}>
        <View style={s.line}>
          <Text numberOfLines={1} style={s.name}>
            {set.name}
          </Text>
          {progress ? <Text style={s.count}>{`${progress.owned} of ${progress.total}`}</Text> : null}
        </View>
        {progress ? <ProgressBar progress={progress} label={set.name} /> : <Text style={s.about}>{aboutSet(set)}</Text>}
      </View>
      {progress ? null : <Icon name="chevron-forward" size={18} color={c.muted} />}
    </Pressable>
  );
});

/** Any set, as a tile. */
export const SetTile = memo(function SetTile({ set, progress, width, logos, onPress }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const about = aboutSet(set, progress);
  const name = (lines) => (
    <Text numberOfLines={lines} style={s.bare}>
      {set.name}
    </Text>
  );
  return (
    <Pressable role="button" aria-label={`${set.name}, ${about}`} onPress={() => onPress(set)} style={(p) => [s.tile, !logos && s.plain, { width }, p.pressed && s.pressed]}>
      <View style={s.art}>
        <SetLogo uri={set.logo} style={{ width: '100%', height: '100%' }} fallback={set.logo ? <Icon name="albums-outline" size={28} color={c.muted} /> : name(logos ? 3 : 2)} />
      </View>
      {set.logo ? name(1) : null}
      <Text numberOfLines={1} style={s.caption}>
        {about}
      </Text>
      {progress ? <ProgressBar progress={progress} label={set.name} /> : null}
    </Pressable>
  );
});

export const SetTileSkeleton = ({ width }) => <Skeleton width={width} height={TILE_HEIGHT} radius={radius.lg} />;
