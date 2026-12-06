// What someone sees when they open a shared portfolio link (/p/<id>): the showcase,
// read-only, with a way to start their own.
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Text, View } from 'react-native';
import { api } from '../api';
import { itemsFromSnapshot, portfolioStats } from '../portfolio';
import Showcase from '../portfolio/Showcase';
import Spotlight from '../portfolio/Spotlight';
import { money, ORANGE, shortDate } from '../theme';
import { Button, useStyles } from '../ui';

const styles = (c) => ({
  header: { paddingHorizontal: 16, paddingVertical: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 1, borderColor: c.line },
  brand: { fontSize: 20, fontWeight: '900', color: c.text },
  body: { flex: 1, width: '100%', maxWidth: 1100, alignSelf: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 12 },
  h1: { color: c.text, fontSize: 22, fontWeight: '900', textAlign: 'center' },
  muted: { color: c.muted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  footer: { padding: 16, paddingTop: 26, gap: 12, alignItems: 'center' },
});

export default function PublicPortfolioScreen({ id, onStart }) {
  const s = useStyles(styles);
  const [portfolio, setPortfolio] = useState(null);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(null);

  useEffect(() => {
    let live = true;
    api.portfolio(id).then((p) => live && setPortfolio(p), (e) => live && setError(e));
    return () => {
      live = false;
    };
  }, [id]);

  const items = useMemo(() => itemsFromSnapshot(portfolio?.items), [portfolio]);
  const stats = useMemo(() => portfolioStats(items), [items]);

  useEffect(() => {
    if (Platform.OS === 'web' && portfolio) document.title = `${portfolio.name}’s Pokémon card portfolio: ${money(stats.total)}`;
  }, [portfolio, stats]);

  const start = <Button icon="scan" label="Build your own portfolio" onPress={onStart} />;

  return (
    <View style={{ flex: 1 }}>
      <View style={s.header}>
        <Text style={s.brand} accessibilityRole="header">🔥 Pokey Fire</Text>
        <Button secondary label="Make yours" onPress={onStart} style={{ paddingVertical: 8 }} />
      </View>
      <View style={s.body}>
        {portfolio ? (
          <Showcase
            name={portfolio.name}
            items={items}
            onOpenItem={setOpen}
            footer={
              <View style={s.footer}>
                <Text style={s.muted}>
                  Shared {shortDate(portfolio.updatedAt)}. Values are market prices for ungraded Near Mint copies on that day; real sale prices vary with condition and grading.
                </Text>
                {start}
                <Text style={s.muted}>Pokey Fire is not affiliated with Pokémon, Nintendo, Creatures or GAME FREAK.</Text>
              </View>
            }
          />
        ) : error ? (
          <View style={s.center}>
            <Text style={s.h1}>{error.status === 404 ? 'This portfolio isn’t shared any more' : 'This portfolio couldn’t be loaded'}</Text>
            <Text style={s.muted}>{error.status === 404 ? 'The owner turned the link off, or the address is mistyped.' : error.message}</Text>
            {start}
          </View>
        ) : (
          <View style={s.center}>
            <ActivityIndicator color={ORANGE} />
          </View>
        )}
      </View>
      {open ? <Spotlight item={open} rank={stats.ranked.indexOf(open) + 1} count={stats.unique} total={stats.total} onClose={() => setOpen(null)} /> : null}
    </View>
  );
}
