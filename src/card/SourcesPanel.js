// Every shop's own prices for one printing, each with its date and a link. They are never mixed together.
import React from 'react';
import { Text, View } from 'react-native';
import { cardmarketUrl, ebaySoldUrl, tcgplayerUrl } from '../../shared/links.js';
import { money, space, tabular, type } from '../theme';
import { useStyles } from '../ui';
import { cardmarketRows, dayText, gradeText } from './cardPage';
import { LinkButton } from './links';

const styles = (c) => ({
  block: { gap: space.sm },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
  name: { ...type.label, color: c.text, flex: 1 },
  small: { ...type.small, color: c.muted },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: 6, borderTopWidth: 1, borderColor: c.line },
  value: { ...type.small, ...tabular, fontWeight: '600', color: c.text },
});

function Shop({ name, asOf, rows, children }) {
  const s = useStyles(styles);
  return (
    <View style={s.block}>
      <View style={s.head}>
        <Text role="heading" aria-level={4} style={s.name}>
          {name}
        </Text>
        {asOf ? <Text style={s.small}>{dayText(asOf)}</Text> : null}
      </View>
      <View>
        {rows
          .filter(([, value]) => value != null)
          .map(([label, value]) => (
            <View key={label} style={s.row}>
              <Text style={s.small}>{label}</Text>
              <Text style={s.value}>{value}</Text>
            </View>
          ))}
      </View>
      {children}
    </View>
  );
}

const usd = (n) => (n == null ? null : money(n));

const searchTcgplayer = (card) => `https://www.tcgplayer.com/search/pokemon/product?${new URLSearchParams({ q: [card.name, card.number].filter(Boolean).join(' ') })}`;

/** Without a `variant`, links to look the card up. `grade` is the owner's copy's. */
export default function SourcesPanel({ card, variant, grade, affiliate }) {
  const s = useStyles(styles);
  const tcg = variant?.tcgplayer;
  const euro = variant?.cardmarket;
  const tcgUrl = tcgplayerUrl(variant ?? { url: searchTcgplayer(card) }, affiliate.tcgplayer);
  return (
    <View style={{ gap: space.xl }}>
      {tcg || tcgUrl ? (
        <Shop name="TCGplayer" asOf={tcg?.asOf} rows={[['Market (what it sells for)', tcg ? usd(tcg.market) ?? 'None yet' : null], ['Lowest asked', usd(tcg?.low)], ['Middle asked', usd(tcg?.mid)], ['Highest asked', usd(tcg?.high)]]}>
          {tcgUrl ? <LinkButton href={tcgUrl} label="See it on TCGplayer" /> : null}
          {tcg ? <Text style={s.small}>This product uses TCGplayer data but is not endorsed or certified by TCGplayer.</Text> : null}
        </Shop>
      ) : null}
      <Shop name="Cardmarket (Europe)" asOf={euro?.asOf} rows={cardmarketRows(euro)}>
        <LinkButton href={cardmarketUrl(card, variant)} label="See it on Cardmarket" />
      </Shop>
      <Shop name="eBay" rows={[]}>
        <LinkButton href={ebaySoldUrl(card, variant, grade, affiliate.ebay)} label={grade ? `See what a ${gradeText(grade)} sold for on eBay` : 'See what it sold for on eBay'} />
      </Shop>
      {affiliate.tcgplayer || affiliate.ebay ? <Text style={s.small}>We may earn money if you buy through these links.</Text> : null}
    </View>
  );
}
