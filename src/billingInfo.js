// Reading what RevenueCat says, kept free of the SDK so it can be tested.
import { ENTITLEMENT } from './pro';

const DAY = 86_400_000;
const DAYS_IN = { DAY: 1, WEEK: 7, MONTH: 30, YEAR: 365 };
const KINDS = { ANNUAL: 'year', MONTHLY: 'month', LIFETIME: 'lifetime' };
const ORDER = ['year', 'month', 'lifetime'];
// A subscription that ran out while the phone was offline stays on this long.
const GRACE = 3 * DAY;

/** How many days a product is free for at first, or null. The stores describe a trial in different places. */
export function trialDays(product) {
  const intro = product?.introPrice;
  if (intro && intro.price === 0) return (DAYS_IN[String(intro.periodUnit).toUpperCase()] || 0) * intro.periodNumberOfUnits || null;
  const period = product?.defaultOption?.freePhase?.billingPeriod;
  return period ? (DAYS_IN[String(period.unit).toUpperCase()] || 0) * period.value || null : null;
}

/** The plans in an offering that the upgrade page knows how to show: [{ kind, price, amount, currency, trial, pkg }], yearly first. */
export function readPlans(offering) {
  return (offering?.availablePackages ?? [])
    .filter((pkg) => KINDS[pkg.packageType] && pkg.product)
    .map((pkg) => ({
      kind: KINDS[pkg.packageType],
      price: pkg.product.priceString,
      amount: pkg.product.price,
      currency: pkg.product.currencyCode,
      trial: pkg.packageType === 'LIFETIME' ? null : trialDays(pkg.product),
      pkg,
    }))
    .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}

/** What a customer's record says about Pro: { pro, expires, renews, manageUrl }. `expires` is null for a lifetime purchase. */
export function readInfo(info) {
  const pro = info?.entitlements?.active?.[ENTITLEMENT];
  return { pro: Boolean(pro), expires: pro?.expirationDate ?? null, renews: Boolean(pro?.willRenew), manageUrl: info?.managementURL ?? null };
}

/** Whether what was last known ({ pro, expires }) still counts, for when RevenueCat can't be asked. */
export function stillPro(saved, now = Date.now()) {
  if (!saved?.pro) return false;
  return !saved.expires || Date.parse(saved.expires) + GRACE > now;
}
