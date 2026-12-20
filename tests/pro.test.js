import { describe, expect, it } from 'vitest';
import { readInfo, readPlans, stillPro, trialDays } from '../src/billingInfo';
import { alertsLeft, autoScansLeft, canUse, countAutoScan, FREE, PRO_FEATURES } from '../src/pro';

const OFF = { on: false, pro: false };
const FREE_PLAN = { on: true, pro: false };
const PRO = { on: true, pro: true };
const NOON = new Date(2026, 11, 19, 12).getTime();
const DAY = 86_400_000;

describe('what Pro unlocks', () => {
  it('is everything while billing is off', () => {
    for (const { key } of PRO_FEATURES) expect(canUse(key, OFF)).toBe(true);
    expect(alertsLeft(50, OFF)).toBe(Infinity);
    expect(autoScansLeft({ day: '2026-12-19', n: 500 }, OFF, NOON)).toBe(Infinity);
  });

  it('is the listed features, and nothing else, once billing is on', () => {
    for (const { key } of PRO_FEATURES) {
      expect(canUse(key, FREE_PLAN)).toBe(false);
      expect(canUse(key, PRO)).toBe(true);
    }
    for (const always of ['scan', 'save', 'export', 'sync', 'anything']) expect(canUse(always, FREE_PLAN)).toBe(true);
  });

  it('describes every feature with an icon the app has', async () => {
    const { default: icons } = await import('../src/ui/icons/icons.json');
    for (const f of PRO_FEATURES) {
      expect(icons[f.icon], f.icon).toBeDefined();
      expect(f.label && f.text).toBeTruthy();
    }
    expect(new Set(PRO_FEATURES.map((f) => f.key)).size).toBe(PRO_FEATURES.length);
  });
});

describe('free limits', () => {
  it('give one price alert', () => {
    expect(alertsLeft(0, FREE_PLAN)).toBe(FREE.alerts);
    expect(alertsLeft(FREE.alerts, FREE_PLAN)).toBe(0);
    expect(alertsLeft(9, FREE_PLAN)).toBe(0);
    expect(alertsLeft(9, PRO)).toBe(Infinity);
  });

  it('count hands-free scans by the day', () => {
    let used = null;
    expect(autoScansLeft(used, FREE_PLAN, NOON)).toBe(FREE.autoScans);
    for (let i = 0; i < FREE.autoScans; i++) used = countAutoScan(used, NOON);
    expect(used).toEqual({ day: '2026-12-19', n: FREE.autoScans });
    expect(autoScansLeft(used, FREE_PLAN, NOON)).toBe(0);
    expect(autoScansLeft(used, PRO, NOON)).toBe(Infinity);
    // A new day starts again.
    expect(autoScansLeft(used, FREE_PLAN, NOON + DAY)).toBe(FREE.autoScans);
    expect(countAutoScan(used, NOON + DAY)).toEqual({ day: '2026-12-20', n: 1 });
  });
});

describe('what RevenueCat says', () => {
  const pkg = (packageType, product) => ({ packageType, product: { priceString: '$1', price: 1, currencyCode: 'USD', ...product } });

  it('finds a free trial wherever the store describes it', () => {
    expect(trialDays({ introPrice: { price: 0, periodUnit: 'DAY', periodNumberOfUnits: 7 } })).toBe(7);
    expect(trialDays({ introPrice: { price: 0, periodUnit: 'WEEK', periodNumberOfUnits: 1 } })).toBe(7);
    expect(trialDays({ introPrice: { price: 1.99, periodUnit: 'MONTH', periodNumberOfUnits: 1 } })).toBe(null); // a discount, not a trial
    expect(trialDays({ defaultOption: { freePhase: { billingPeriod: { unit: 'DAY', value: 3 } } } })).toBe(3);
    expect(trialDays({})).toBe(null);
    expect(trialDays(null)).toBe(null);
  });

  it('lists the plans it knows, yearly first', () => {
    const offering = {
      availablePackages: [
        pkg('LIFETIME', { priceString: '$99.00', price: 99, introPrice: { price: 0, periodUnit: 'DAY', periodNumberOfUnits: 7 } }),
        pkg('MONTHLY', { priceString: '$4.99', price: 4.99 }),
        pkg('WEEKLY', {}),
        pkg('ANNUAL', { priceString: '$29.99', price: 29.99, introPrice: { price: 0, periodUnit: 'DAY', periodNumberOfUnits: 7 } }),
      ],
    };
    const plans = readPlans(offering);
    expect(plans.map((p) => [p.kind, p.price, p.trial])).toEqual([['year', '$29.99', 7], ['month', '$4.99', null], ['lifetime', '$99.00', null]]);
    expect(plans[0].pkg).toBe(offering.availablePackages[3]);
    expect(readPlans(null)).toEqual([]);
  });

  it('reads whether someone has Pro', () => {
    expect(readInfo({ entitlements: { active: {} }, managementURL: null })).toEqual({ pro: false, expires: null, renews: false, manageUrl: null });
    expect(readInfo({ entitlements: { active: { pro: { expirationDate: '2027-01-01T00:00:00Z', willRenew: true } } }, managementURL: 'https://m.test' })).toEqual({ pro: true, expires: '2027-01-01T00:00:00Z', renews: true, manageUrl: 'https://m.test' });
    expect(readInfo({ entitlements: { active: { other: {} } } }).pro).toBe(false);
    expect(readInfo(undefined).pro).toBe(false);
  });

  it('keeps Pro on without a connection, for a few days past its end', () => {
    const ends = new Date(NOON).toISOString();
    expect(stillPro({ pro: true, expires: ends }, NOON - DAY)).toBe(true);
    expect(stillPro({ pro: true, expires: ends }, NOON + 2 * DAY)).toBe(true);
    expect(stillPro({ pro: true, expires: ends }, NOON + 4 * DAY)).toBe(false);
    expect(stillPro({ pro: true, expires: null }, NOON + 999 * DAY)).toBe(true); // bought for good
    expect(stillPro({ pro: false, expires: null }, NOON)).toBe(false);
    expect(stillPro(null, NOON)).toBe(false);
  });
});
