// The upgrade page: what Pro adds, what it costs, and buying it. Also where someone who has Pro manages it.
import React, { useEffect, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { buy, manage, plans as loadPlans, restore, useBilling } from '../billing';
import { useNav } from '../nav';
import { PRO_FEATURES, PRO_PRICES } from '../pro';
import { useAccount } from '../store';
import { money, radius, shortDate, space, type, useTheme } from '../theme';
import { Button, FullScreen, Icon, Panel, Spinner, useStyles, useToast } from '../ui';

const styles = (c) => ({
  lead: { ...type.title, fontSize: 24, lineHeight: 30, color: c.text },
  muted: { ...type.small, color: c.muted },
  feature: { flexDirection: 'row', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  name: { ...type.label, color: c.text },
  plan: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  chosen: { backgroundColor: c.soft },
  planName: { ...type.body, fontWeight: '500', color: c.text },
  strong: { fontWeight: '700' },
  mark: { width: 22, height: 22, borderRadius: radius.pill, borderWidth: 2, borderColor: c.field, alignItems: 'center', justifyContent: 'center' },
  markOn: { borderColor: c.text },
  dot: { width: 10, height: 10, borderRadius: radius.pill, backgroundColor: c.text },
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: space.lg },
  link: { minHeight: 44, justifyContent: 'center' },
  linkText: { ...type.small, fontWeight: '600', color: c.text, textDecorationLine: 'underline' },
});

const STORE = { ios: 'your App Store settings', android: 'Google Play', web: 'your account here' }[Platform.OS] ?? 'your account';

// What's shown until the store's own prices arrive, and can't be bought.
const SHOWN_FIRST = [
  { kind: 'year', price: money(PRO_PRICES.year), amount: PRO_PRICES.year, currency: PRO_PRICES.currency, trial: PRO_PRICES.trialDays },
  { kind: 'month', price: money(PRO_PRICES.month), amount: PRO_PRICES.month, currency: PRO_PRICES.currency, trial: null },
];

const PLAN_NAMES = { year: 'Yearly', month: 'Monthly', lifetime: 'Once, for good' };

function planLine(plan) {
  if (plan.kind === 'year') return [`${plan.price} a year`, `${money(plan.amount / 12, plan.currency)} a month`, plan.trial ? `${plan.trial} days free` : null].filter(Boolean).join(' · ');
  if (plan.kind === 'month') return [`${plan.price} a month`, plan.trial ? `${plan.trial} days free` : null].filter(Boolean).join(' · ');
  return `${plan.price}, paid once`;
}

function terms(plan) {
  if (plan.kind === 'lifetime') return 'One payment. No subscription.';
  const each = plan.kind === 'year' ? 'year' : 'month';
  return `${plan.trial ? `Free for ${plan.trial} days, then ` : ''}${plan.price} a ${each}. It renews each ${each} until you cancel, which you can do any time in ${STORE}.`;
}

function TextLink({ label, onPress }) {
  const s = useStyles(styles);
  return (
    <Pressable role="button" onPress={onPress} style={s.link}>
      <Text style={s.linkText}>{label}</Text>
    </Pressable>
  );
}

/** `member`: for someone who has Pro, so without what the free plan gets. */
function Features({ first, member }) {
  const s = useStyles(styles);
  const { c } = useTheme();
  // The one they came for leads.
  const list = [...PRO_FEATURES].sort((a, b) => (b.key === first) - (a.key === first));
  return (
    <Panel flush>
      {list.map((f) => (
        <View key={f.key} style={s.feature}>
          <Icon name={f.icon} size={22} color={c.muted} style={{ marginTop: 1 }} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.name}>{f.label}</Text>
            <Text style={s.muted}>{member || !f.free ? f.text : `${f.text} ${f.free}`}</Text>
          </View>
        </View>
      ))}
    </Panel>
  );
}

function Plans({ list, chosen, onChoose }) {
  const s = useStyles(styles);
  return (
    <Panel flush>
      {list.map((plan) => {
        const on = plan.kind === chosen;
        return (
          <Pressable key={plan.kind} role="radio" aria-checked={on} onPress={() => onChoose(plan.kind)} style={(p) => [s.plan, (on || p.pressed) && s.chosen]}>
            <View style={[s.mark, on && s.markOn]}>{on ? <View style={s.dot} /> : null}</View>
            <View style={{ flex: 1 }}>
              <Text style={[s.planName, on && s.strong]}>{PLAN_NAMES[plan.kind]}</Text>
              <Text style={s.muted}>{planLine(plan)}</Text>
            </View>
          </Pressable>
        );
      })}
    </Panel>
  );
}

/** For someone who has Pro already. */
function Member({ billing, onClose }) {
  const s = useStyles(styles);
  const toast = useToast();
  const date = shortDate(billing.expires);
  const line = !billing.expires ? 'Yours for good.' : billing.renews ? `Renews on ${date}.` : `Ends on ${date}. It won’t renew.`;
  const nowhere = Platform.OS === 'web' ? 'That needs a connection. Try again in a moment.' : `Manage it in ${STORE}.`;
  const open = () => manage().then((opened) => opened || toast(nowhere), () => toast('That couldn’t be opened.', { tone: 'bad' }));
  return (
    <>
      <View style={{ gap: space.xs }}>
        <Text role="heading" aria-level={2} style={s.lead}>
          You have Pro
        </Text>
        <Text style={s.muted}>{line}</Text>
      </View>
      <Features member />
      {billing.expires ? <Button secondary label="Manage subscription" onPress={open} /> : null}
      <Button label="Done" onPress={onClose} />
    </>
  );
}

export default function ProOverlay({ feature, onClose }) {
  const s = useStyles(styles);
  const toast = useToast();
  const { open } = useNav();
  const billing = useBilling();
  const user = useAccount();
  const [list, setList] = useState(null); // null while loading, false when it failed
  const [chosen, setChosen] = useState('year');
  const [busy, setBusy] = useState(null); // 'buy' | 'restore'
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let live = true;
    setList(null);
    loadPlans().then(
      (found) => live && setList(found.length ? found : false),
      () => live && setList(false),
    );
    return () => {
      live = false;
    };
  }, [tries]);

  const shown = list || SHOWN_FIRST;
  const plan = shown.find((p) => p.kind === chosen) ?? shown[0];
  // On the web Pro belongs to an account, so that it isn't lost with the browser's storage.
  const needsAccount = Platform.OS === 'web' && !user;
  const wanted = PRO_FEATURES.find((f) => f.key === feature);

  async function run(kind, work, done) {
    setBusy(kind);
    try {
      done(await work());
    } catch (err) {
      toast(err.message, { tone: 'bad' });
    } finally {
      setBusy(null);
    }
  }
  const purchase = () =>
    run('buy', () => buy(plan), (pro) => {
      if (!pro) return;
      toast('Welcome to Pro');
      onClose();
    });
  const lookForPurchase = () => run('restore', restore, (pro) => toast(pro ? 'Pro is back' : 'No purchase was found for this account.'));

  if (billing.pro) {
    return (
      <FullScreen title="Poke Fire Pro" onClose={onClose} maxWidth={560}>
        <Member billing={billing} onClose={onClose} />
      </FullScreen>
    );
  }

  const action = needsAccount ? (
    <Button label="Sign in to get Pro" onPress={() => open('account')} />
  ) : list === false ? (
    <Button secondary label="Try again" onPress={() => setTries((n) => n + 1)} />
  ) : (
    <Button label={plan.trial ? `Try free for ${plan.trial} days` : 'Get Pro'} loading={busy === 'buy' || list === null} disabled={busy === 'restore'} onPress={purchase} />
  );
  const footer = (
    <>
      {action}
      <Text style={[s.muted, { textAlign: 'center' }]}>{list === false ? 'Prices couldn’t be loaded. Check your connection.' : needsAccount ? 'Pro goes with your account, so it works on every device you sign in on.' : terms(plan)}</Text>
    </>
  );

  return (
    <FullScreen title="Poke Fire Pro" onClose={onClose} maxWidth={560} footer={footer}>
      <View style={{ gap: space.xs }}>
        <Text role="heading" aria-level={2} style={s.lead}>
          {wanted ? `${wanted.label} is part of Pro` : 'See what your collection is doing'}
        </Text>
        <Text style={s.muted}>Scanning, saving and today’s prices stay free, with no limit.</Text>
      </View>
      <Features first={feature} />
      <View role="radiogroup" aria-label="Plan">
        <Plans list={shown} chosen={plan.kind} onChoose={setChosen} />
      </View>
      <View style={s.links}>
        {busy === 'restore' ? <Spinner label="Checking" style={{ minHeight: 44 }} /> : <TextLink label="Restore a purchase" onPress={lookForPurchase} />}
        <TextLink label="Terms" onPress={() => open('legal', { page: 'terms' })} />
        <TextLink label="Privacy" onPress={() => open('legal', { page: 'privacy' })} />
      </View>
    </FullScreen>
  );
}
