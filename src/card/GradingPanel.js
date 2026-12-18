import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { ebaySoldUrl } from '../../shared/links.js';
import { money, radius, space, type, useTheme } from '../theme';
import { Chip, ChipRow, Icon, Segmented, TextField, useStyles } from '../ui';
import { GRADERS, worthGrading } from '../value/grading';
import { dayText, parseMoney } from './cardPage';
import { LinkButton } from './links';

const styles = (c) => ({
  small: { ...type.small, color: c.muted },
  pair: { flexDirection: 'row', gap: space.sm },
  stat: { flex: 1, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: c.line },
  figure: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.4, color: c.text },
  caption: { ...type.caption, fontWeight: '500', color: c.muted },
  verdict: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  verdictText: { ...type.label, fontSize: 16, lineHeight: 22, color: c.text },
});

const VERDICTS = {
  yes: { icon: 'checkmark-circle', tone: 'good', text: 'Worth grading' },
  maybe: { icon: 'help-circle', tone: 'warn', text: 'It depends on the grade' },
  no: { icon: 'close-circle', tone: 'bad', text: 'Not worth grading' },
};

const amount = (text) => {
  const n = parseMoney(text);
  return n > 0 ? n : null;
};
const badAmount = (text) => (text.trim() && amount(text) == null ? 'Type a price, like 250' : null);

/** `raw` is what the card sells for ungraded; `guess` says that's only an asking price. */
export default function GradingPanel({ card, variant, raw, guess, affiliate }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  const [company, setCompany] = useState('PSA');
  const [tierId, setTierId] = useState(null);
  const [ten, setTen] = useState('');
  const [nine, setNine] = useState('');

  const grader = GRADERS.find((g) => g.id === company);
  // With no tier picked: PSA's own default, or the grader's first that takes a single card.
  const wanted = tierId ?? (company === 'PSA' ? null : (grader.tiers.find((t) => !t.minCards) || grader.tiers[0]).id);
  const result = worthGrading({ raw, psa10: amount(ten), psa9: amount(nine), tier: wanted });
  const verdict = VERDICTS[result.verdict];
  const picked = grader.tiers.find((t) => t.id === tierId);
  const movedUp = picked && result.tier && picked.id !== result.tier.id;
  const tier = result.tier;

  const price = (grade, value, setValue) => (
    <View style={{ flex: 1, gap: space.sm }}>
      <TextField label={`A ${grade} sells for`} placeholder="$0" inputMode="decimal" value={value} onChangeText={setValue} error={badAmount(value)} />
      <LinkButton href={ebaySoldUrl(card, variant, { company, value: grade }, affiliate.ebay)} label={`Sold ${company} ${grade}s`} name={`Sold ${company} ${grade}s of this card on eBay`} />
    </View>
  );

  return (
    <View style={{ gap: space.lg }}>
      <Segmented
        label="Grading company"
        options={GRADERS.map((g) => ({ key: g.id, label: g.id }))}
        value={company}
        onChange={(id) => {
          setCompany(id);
          setTierId(null);
        }}
      />
      <View style={{ gap: space.sm }}>
        <ChipRow>
          {grader.tiers.map((t) => (
            <Chip key={t.id} label={t.name} sub={money(t.price)} selected={tier?.id === t.id} onPress={() => setTierId(t.id)} />
          ))}
        </ChipRow>
        {tier ? (
          <Text style={s.small}>
            {[
              movedUp ? `At this value ${company} would charge for ${tier.name}.` : null,
              `${tier.name} takes ${tier.turnaround}.`,
              tier.minCards ? `At least ${tier.minCards} cards.` : null,
              tier.members ? `${company} members only.` : null,
            ]
              .filter(Boolean)
              .join(' ')}
          </Text>
        ) : null}
      </View>
      <View style={s.pair}>
        <View style={s.stat}>
          <Text style={s.caption}>Cost with postage</Text>
          <Text style={s.figure}>{money(result.cost)}</Text>
        </View>
        <View style={s.stat}>
          <Text style={s.caption}>{`Break-even for a ${company} 10`}</Text>
          <Text style={s.figure}>{`$${Number(result.breakEven10).toLocaleString('en-US')}`}</Text>
        </View>
      </View>
      <View style={s.pair}>
        {price('10', ten, setTen)}
        {price('9', nine, setNine)}
      </View>
      <View role="status" aria-live="polite" style={s.verdict}>
        {verdict ? <Icon name={verdict.icon} size={22} color={c[verdict.tone]} /> : null}
        <View style={{ flex: 1, gap: 2 }}>
          {verdict ? <Text style={s.verdictText}>{verdict.text}</Text> : null}
          <Text style={[s.small, !verdict && { color: c.text }]}>{result.why}</Text>
        </View>
      </View>
      <Text style={s.small}>
        {[
          `Compared with selling it ungraded${guess ? ' at the asking price' : ''}, after eBay’s fees.`,
          `${company} prices checked ${dayText(grader.lastVerified)}${grader.verified === 'official' ? '' : ' on other sites'}.`,
          grader.notes,
        ]
          .filter(Boolean)
          .join(' ')}
      </Text>
    </View>
  );
}
