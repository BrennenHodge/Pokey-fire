import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { cardmarketUrl, ebaySoldUrl, tcgplayerUrl } from '../../shared/links.js';
import { money, radius, space, tabular, type, useTheme } from '../theme';
import { Icon, useStyles } from '../ui';
import { FEES_VERSION } from '../value/fees';
import { amountText, byKept, dayText } from './cardPage';
import { LinkButton } from './links';

const styles = (c) => ({
  advice: { ...type.body, fontWeight: '600', color: c.text },
  small: { ...type.small, color: c.muted },
  list: { borderWidth: 1, borderColor: c.line, borderRadius: radius.md, overflow: 'hidden' },
  divider: { borderTopWidth: 1, borderColor: c.line },
  head: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm, paddingHorizontal: space.md },
  pressed: { backgroundColor: c.soft },
  name: { ...type.small, fontWeight: '600', color: c.text },
  keep: { ...type.small, ...tabular, fontWeight: '700', color: c.text, textAlign: 'right' },
  caption: { ...type.caption, fontWeight: '500', color: c.muted },
  body: { paddingHorizontal: space.md, paddingBottom: space.md, gap: space.sm },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
  amount: { ...type.small, ...tabular, color: c.text },
  total: { borderTopWidth: 1, borderColor: c.line, paddingTop: space.sm },
  links: { flexDirection: 'row', gap: space.sm },
});

const EFFORT = { low: 'Easy', medium: 'Some work', high: 'A lot of work' };

/** The links that help price and sell this card, one for each shop. */
function shopLinks({ card, variant, grade, affiliate }) {
  const tcgplayer = grade ? null : tcgplayerUrl(variant, affiliate.tcgplayer);
  return [
    tcgplayer && { label: 'TCGplayer', name: 'This card on TCGplayer', href: tcgplayer },
    { label: 'eBay sold', name: 'Sold listings on eBay', href: ebaySoldUrl(card, variant, grade, affiliate.ebay) },
    { label: 'Cardmarket', name: 'This card on Cardmarket', href: cardmarketUrl(card, variant) },
  ].filter(Boolean);
}

export default function SellPanel({ card, variant, grade, quantity, plan, guess, affiliate }) {
  const s = useStyles(styles);
  const [open, setOpen] = useState(null);
  const options = byKept(plan.options);
  return (
    <View style={{ gap: space.md }}>
      <Text style={s.advice}>{plan.recommendation}</Text>
      {guess && options.length ? <Text style={s.small}>Worked out from an asking price, so check what it really sells for first.</Text> : null}
      {options.length ? (
        <View style={s.list}>
          {options.map((o, i) => (
            <Option key={o.id} option={o} divided={i > 0} open={open === o.id} onToggle={() => setOpen(open === o.id ? null : o.id)} />
          ))}
        </View>
      ) : null}
      <View style={s.links}>
        {shopLinks({ card, variant, grade, affiliate }).map((l) => (
          <LinkButton key={l.label} {...l} plain style={{ flex: 1, paddingHorizontal: space.xs }} />
        ))}
      </View>
      {options.length ? <Text style={s.small}>{`What you keep ${quantity > 1 ? `for ${quantity === 2 ? 'both' : `all ${quantity}`}, ` : ''}after fees and postage. Fees checked ${dayText(FEES_VERSION)}.`}</Text> : null}
    </View>
  );
}

function Option({ option: o, divided, open, onToggle }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const range = typeof o.net !== 'number';
  const line = (label, text, style) => (
    <View key={label} style={[s.line, style]}>
      <Text style={[s.small, { flex: 1 }]}>{label}</Text>
      <Text style={[s.amount, style && { fontWeight: '700' }]}>{text}</Text>
    </View>
  );
  return (
    <View style={divided && s.divider}>
      <Pressable role="button" aria-expanded={open} onPress={onToggle} style={(p) => [s.head, (p.pressed || p.hovered) && s.pressed]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.name}>{o.name}</Text>
          <Text style={s.caption}>{[EFFORT[o.effort], o.estimate ? 'estimate' : null].filter(Boolean).join(' · ')}</Text>
        </View>
        <Text style={s.keep}>{range ? `${money(o.net.low)}\nto ${money(o.net.high)}` : money(o.net)}</Text>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={16} color={c.muted} />
      </Pressable>
      {open ? (
        <View style={s.body}>
          <Text style={s.small}>{o.why}</Text>
          <View style={{ gap: space.xs }}>
            {line('Sells for about', amountText(o.gross))}
            {o.fees.map((f) => line(f.label, `${range ? 'about ' : ''}−${money(f.amount)}`))}
            {o.shipping ? line('Postage and packing', `−${money(o.shipping)}`) : null}
            {line(o.payout === 'credit' ? 'You get in store credit' : 'You keep', amountText(o.net), s.total)}
          </View>
          <Text style={s.small}>{[`Takes: ${o.speed.charAt(0).toLowerCase()}${o.speed.slice(1)}.`, ...o.notes].join(' ')}</Text>
          <Text style={s.small}>{o.estimate ? `An estimate, checked ${dayText(o.lastVerified)}.` : `Fees checked ${dayText(o.lastVerified)}.`}</Text>
          <LinkButton href={o.sourceUrl} label="Where these numbers come from" />
        </View>
      ) : null}
    </View>
  );
}
