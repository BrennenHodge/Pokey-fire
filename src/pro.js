// The one place that knows what Pro includes and costs. Billing isn't connected, so everything is unlocked.
const BILLING_ON = false;

export const PRO_FEATURES = [
  { key: 'history', label: 'Price history' },
  { key: 'alerts', label: 'Price alerts' },
  { key: 'graded', label: 'Graded prices' },
  { key: 'analysis', label: 'Portfolio analysis' },
];

export const PRO_PRICES = { currency: 'USD', month: 4.99, year: 29.99, lifetime: 79 };

export const isPro = () => !BILLING_ON;

/** Can this person use a feature? Anything not listed above is always free. */
export const canUse = (feature) => isPro() || !PRO_FEATURES.some((f) => f.key === feature);
