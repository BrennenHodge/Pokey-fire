// The one place that knows what's free, what Pro adds and what it costs. Whether someone has Pro, and
// buying it, is src/billing.js.

/** The entitlement's identifier in RevenueCat. */
export const ENTITLEMENT = 'pro';

/** What the upgrade page shows until the store's own prices arrive. */
export const PRO_PRICES = { currency: 'USD', month: 4.99, year: 29.99, trialDays: 7 };

/** How much of each limited thing everyone gets. Scanning by tapping the button, and saving cards, have no limit. */
export const FREE = { alerts: 1, historyDays: 30, autoScans: 20 };

/** `text` is what it is; `free` is what someone without Pro gets of it, where that's something. */
export const PRO_FEATURES = [
  { key: 'history', icon: 'trending-up', label: 'Full price history', text: 'Every price we have, for a card and for your whole collection.', free: 'Free shows the past month.' },
  { key: 'alerts', icon: 'notifications-outline', label: 'Unlimited price alerts', text: 'Know when any card you’re watching moves.', free: 'Free includes one.' },
  { key: 'grading', icon: 'ribbon-outline', label: 'Grading calculator', text: 'What grading costs, and what a 10 has to sell for to be worth it.' },
  { key: 'analysis', icon: 'stats-chart-outline', label: 'Collection insights', text: 'What moved, which sets hold the value and what you paid.' },
  { key: 'autoScan', icon: 'scan-outline', label: 'Hands-free scanning', text: 'Scan a whole pile without tapping.', free: `Free includes ${FREE.autoScans} cards a day this way.` },
];

/**
 * Can this person use a feature? `billing` is { on, pro } from src/billing.js. Anything not listed above is
 * always free, and so is everything where billing isn't switched on.
 */
export const canUse = (feature, { on, pro }) => !on || pro || !PRO_FEATURES.some((f) => f.key === feature);

/** How many more price alerts can be set, with `count` set already. */
export const alertsLeft = (count, billing) => (canUse('alerts', billing) ? Infinity : Math.max(0, FREE.alerts - count));

const dayOf = (now) => {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** How many more cards the camera may take by itself today. `used` is the 'autoScans' setting: { day, n }. */
export function autoScansLeft(used, billing, now = Date.now()) {
  if (canUse('autoScan', billing)) return Infinity;
  return Math.max(0, FREE.autoScans - (used?.day === dayOf(now) ? used.n : 0));
}

/** The 'autoScans' setting after `more` cards taken automatically. */
export function countAutoScan(used, now = Date.now(), more = 1) {
  const day = dayOf(now);
  return { day, n: (used?.day === day ? used.n : 0) + more };
}
