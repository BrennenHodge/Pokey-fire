// The top of the card page: its picture, its name and what it's worth.
import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import HoloCard from '../portfolio/HoloCard';
import { money, space, tabular, type, useTheme, worthText } from '../theme';
import { Button, Icon, Skeleton, useStyles } from '../ui';
import { conditionOf } from '../value/condition';
import { changeText, gradeText, lastChange, priceKind, priceNote, rangeText, sourceText } from './cardPage';
import { CardZoom } from './CardZoom';

const styles = (c) => ({
  name: { ...type.title, color: c.text },
  small: { ...type.small, ...tabular, color: c.muted },
  kind: { ...type.small, fontWeight: '600', color: c.muted },
  price: { ...type.display, color: c.text },
  // Anything that isn't a market price is quieter, so the two can't be mistaken for each other.
  guess: { ...type.display, fontSize: 30, lineHeight: 38, fontWeight: '500', letterSpacing: -0.6, color: c.muted },
  change: { flexDirection: 'row', alignItems: 'center', gap: 2 },
});

export function CardPhoto({ view, width }) {
  const [zoomed, setZoomed] = useState(false);
  return (
    <>
      <Pressable role="button" aria-label={`${view.name}: see the picture full screen`} onPress={() => setZoomed(true)} style={{ alignSelf: 'center', cursor: 'zoom-in' }}>
        <HoloCard key={view.picture} uri={view.picture} preview={view.preview} width={width} name={view.name} caption={view.setName} interactive eager />
      </Pressable>
      {zoomed ? <CardZoom view={view} onClose={() => setZoomed(false)} /> : null}
    </>
  );
}

export function CardName({ view, align }) {
  const s = useStyles(styles);
  const details = [view.setName, view.numberText, view.rarity, view.lang === 'ja' ? 'Japanese' : null].filter(Boolean);
  return (
    <View style={{ gap: 2 }}>
      <Text role="heading" aria-level={2} style={[s.name, { textAlign: align }]}>
        {view.name}
      </Text>
      {details.length ? <Text style={[s.small, { textAlign: align }]}>{details.join(' · ')}</Text> : null}
    </View>
  );
}

const KINDS = { market: 'Market price', asking: 'Asking price, not a sale', converted: 'Estimate', estimate: 'Estimate' };

/** `label` names the printing when there's no list of them to choose from. */
export function PriceHero({ variant, label, item, unlisted, loading, error, onRetry, align }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const kind = priceKind(variant);
  const side = { alignItems: align === 'center' ? 'center' : 'flex-start' };
  if (kind === 'none' && loading) {
    return (
      <View style={side} aria-busy aria-label="Loading the price">
        <Skeleton width={96} height={14} style={{ marginVertical: 3 }} />
        <Skeleton width={168} height={38} style={{ marginVertical: 4 }} />
        <Skeleton width={152} height={14} style={{ marginVertical: 3 }} />
        <Skeleton width={200} height={14} style={{ marginVertical: 3 }} />
      </View>
    );
  }
  const center = { textAlign: align };
  const range = rangeText(variant);
  const note = priceNote(variant);
  const source = sourceText(variant, { brief: true });
  const change = lastChange(item);
  const tone = change?.amount > 0 ? c.good : c.bad;
  // With no market price, the owner's own figure is the price.
  const own = kind === 'none' && item?.priceSource === 'manual' && item.price != null;
  const heading = [own ? gradeText(item.grade) ?? 'Your own value' : KINDS[kind], own ? null : label].filter(Boolean).join(' · ');
  return (
    <View style={side}>
      {heading ? <Text style={[s.kind, center, KINDS[kind] && kind !== 'market' && { color: c.warn }]}>{heading}</Text> : null}
      {own ? <Text style={[s.price, center]}>{money(item.price)}</Text> : null}
      {kind === 'none' && !own ? <Text style={[s.guess, center]}>{error ? 'Price didn’t load' : 'No price yet'}</Text> : null}
      {kind === 'market' ? <Text style={[s.price, center]}>{money(variant.price)}</Text> : null}
      {kind !== 'market' && kind !== 'none' ? <Text style={[s.guess, center]}>{worthText(variant.price, kind !== 'asking')}</Text> : null}
      {source ? <Text style={[s.small, center]}>{source}</Text> : null}
      {range ? <Text style={[s.small, center]}>{range}</Text> : null}
      {note ? <Text style={[s.small, center, { maxWidth: 340 }]}>{note}</Text> : null}
      {unlisted && kind === 'none' && !own ? <Text style={[s.small, center, { maxWidth: 340 }]}>None of the shops we check list this card. You can look it up below.</Text> : null}
      {change ? (
        <View style={s.change}>
          <Icon name={change.amount > 0 ? 'arrow-up' : 'arrow-down'} size={14} color={tone} />
          <Text style={s.small}>
            <Text style={{ fontWeight: '600', color: tone }}>{`${change.amount > 0 ? 'Up' : 'Down'} ${changeText(change)}`}</Text>
            {' since the last update'}
          </Text>
        </View>
      ) : null}
      {own ? null : <YourPrice item={item} variant={variant} style={[s.small, center]} />}
      {error && kind === 'none' && !own ? <Button secondary label="Try again" onPress={onRetry} style={{ marginTop: space.sm }} /> : null}
    </View>
  );
}

// Only when the owner's copy counts for something other than the price above.
function YourPrice({ item, variant, style }) {
  const { c } = useTheme();
  if (item?.price == null || item.price === variant?.price) return null;
  const why = item.manualPrice != null ? 'your own value' : gradeText(item.grade) ?? conditionOf(item.condition).label;
  return (
    <Text style={style}>
      <Text style={{ color: c.text, fontWeight: '600' }}>{`Yours: ${worthText(item.price, item.priceEstimate)}`}</Text>
      {` · ${why}`}
    </Text>
  );
}
