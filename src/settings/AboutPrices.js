import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { refreshPrices, useItems, useSetting } from '../store';
import { relativeDate, shortDate, space, type } from '../theme';
import { Button, Panel, useStyles, useToast } from '../ui';

const styles = (c) => ({
  heading: { ...type.heading, color: c.text },
  text: { ...type.body, color: c.text },
  muted: { ...type.small, color: c.muted },
});

/** Where prices come from, and how fresh the owner's are. */
export default function AboutPrices() {
  const s = useStyles(styles);
  return (
    <>
      <Freshness />
      <Section title="TCGplayer">
        <Text style={s.text}>US prices, updated about once a day. We show the market price, which comes from what people recently paid for Near Mint cards.</Text>
        <Text style={s.muted}>This product uses TCGplayer data but is not endorsed or certified by TCGplayer.</Text>
      </Section>
      <Section title="Cardmarket">
        <Text style={s.text}>European prices. If that’s all there is for a card, we convert it to dollars and say “About”.</Text>
      </Section>
      <Section title="How we use them">
        <Text style={s.text}>Each price comes from one source and shows its date. We never mix two sources, and a Japanese card never gets an English card’s price.</Text>
        <Text style={s.text}>For worn cards, we take a share of the Near Mint price, marked as an estimate. For graded cards, you can enter what yours is worth.</Text>
      </Section>
    </>
  );
}

function Section({ title, children }) {
  const s = useStyles(styles);
  return (
    <View style={{ gap: space.sm }}>
      <Text role="heading" aria-level={2} style={s.heading}>
        {title}
      </Text>
      {children}
    </View>
  );
}

function Freshness() {
  const s = useStyles(styles);
  const toast = useToast();
  const items = useItems();
  const [lastRefresh] = useSetting('lastRefresh');
  const [busy, setBusy] = useState(false);
  if (!items.length) return null;
  const newest = items.map((i) => i.priceAsOf).filter(Boolean).sort().at(-1);

  async function refresh() {
    setBusy(true);
    const { updated, error } = await refreshPrices().catch((e) => ({ error: e.message }));
    setBusy(false);
    if (updated) toast(error ? 'Some prices couldn’t be checked.' : 'Prices are up to date', error ? { tone: 'bad' } : undefined);
    else toast(error ?? 'There were no new prices.', error ? { tone: 'bad' } : undefined);
  }

  return (
    <Panel>
      <View style={{ gap: 2 }}>
        <Text role="heading" aria-level={2} style={s.heading}>
          {newest ? `Your prices are from ${shortDate(newest)}` : 'Your cards don’t have prices yet'}
        </Text>
        {lastRefresh ? <Text style={s.muted}>We last checked {relativeDate(lastRefresh)}.</Text> : null}
      </View>
      <Button secondary icon="refresh" label="Check prices now" loading={busy} onPress={refresh} />
    </Panel>
  );
}
