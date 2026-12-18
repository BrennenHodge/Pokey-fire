import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { budgetLimits } from '../server/src/budget.js';
import { cloudflareServices } from '../server/src/services/cloudflare.js';
import { memoryServices } from '../server/src/services/memory.js';

const device = (n) => `device${String(n).padStart(14, '0')}`;
const budgetWith = (vars) => memoryServices({ vars }).budget;

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-06T22:00:00Z') }));
afterEach(() => vi.useRealTimers());

test('limits come from settings, and a missing or broken setting falls back to the default', () => {
  expect(budgetLimits({})).toMatchObject({ device: 100, ip: 200, usd: 5, estimate: 0.01 });
  expect(budgetLimits({ SCANS_PER_DEVICE_PER_DAY: '7', SCANS_PER_IP_PER_DAY: '', AI_USD_PER_DAY: 'lots' })).toMatchObject({ device: 7, ip: 200, usd: 5 });
  expect(budgetLimits({ AI_USD_PER_DAY: '0' }).usd).toBe(0);
});

describe('scan counts', () => {
  test('a device is cut off at its limit until UTC midnight', async () => {
    const budget = budgetWith({ SCANS_PER_DEVICE_PER_DAY: '2' });
    const scan = () => budget.reserve({ device: device(1), ip: '1.1.1.1' });
    expect(await scan()).toEqual({ ok: true, ticket: expect.any(String) });
    expect((await scan()).ok).toBe(true);
    expect(await scan()).toEqual({ ok: false, code: 'device-limit', retryAfter: 2 * 60 * 60 });
    expect((await budget.reserve({ device: device(2), ip: '1.1.1.1' })).ok).toBe(true);
    vi.setSystemTime(new Date('2026-12-07T00:00:01Z'));
    expect((await scan()).ok).toBe(true);
  });

  test('changing the device id does not get past the limit for an address', async () => {
    const budget = budgetWith({ SCANS_PER_IP_PER_DAY: '3' });
    for (let n = 0; n < 3; n++) expect((await budget.reserve({ device: device(n), ip: '1.1.1.1' })).ok).toBe(true);
    expect((await budget.reserve({ device: device(9), ip: '1.1.1.1' })).code).toBe('device-limit');
    expect((await budget.reserve({ device: device(9), ip: '2.2.2.2' })).ok).toBe(true);
  });

  test('without a device id an address gets 60', async () => {
    const budget = budgetWith({ AI_USD_PER_DAY: '100' });
    for (let n = 0; n < 60; n++) expect((await budget.reserve({ device: null, ip: '1.1.1.1' })).ok).toBe(true);
    expect((await budget.reserve({ device: null, ip: '1.1.1.1' })).code).toBe('device-limit');
    expect((await budget.reserve({ device: device(1), ip: '1.1.1.1' })).ok).toBe(true);
  });
});

describe('spending', () => {
  const who = { device: device(1), ip: '1.1.1.1' };

  test('stops everyone when the next scan might go over the day’s dollars', async () => {
    const budget = budgetWith({ AI_USD_PER_DAY: '0.06', EST_USD_PER_SCAN: '0.01' });
    for (const ok of [true, true, false]) {
      const scan = await budget.reserve(who);
      expect(scan.ok).toBe(ok);
      if (ok) await budget.settle(scan.ticket, { usd: 0.01 });
      else expect(scan).toMatchObject({ code: 'daily-limit', retryAfter: 7200 });
    }
    expect((await budget.reserve({ device: device(2), ip: '2.2.2.2' })).code).toBe('daily-limit');
  });

  test('scans sent all at once can’t go over it either, when each turns out to cost the most', async () => {
    const budget = budgetWith({ AI_USD_PER_DAY: '5' });
    const all = await Promise.all(Array.from({ length: 1800 }, (_, n) => budget.reserve({ device: device(n), ip: `1.1.1.${n % 30}` })));
    const refused = all.filter((r) => !r.ok);
    // It's only for now: today's money isn't gone.
    expect(refused.every((r) => r.code === 'too-fast' && r.retryAfter === 60)).toBe(true);
    for (const { ok, ticket } of all) if (ok) await budget.settle(ticket, { usd: 0.05 });
    expect((await budget.status()).usd).toBeLessThanOrEqual(5);
    expect((await budget.status()).usd).toBeGreaterThan(4);
  });

  test('a scan that never finishes doesn’t hold the others up for long', async () => {
    const budget = budgetWith({ AI_USD_PER_DAY: '1' });
    const scan = () => budget.reserve(who);
    while ((await scan()).ok);
    expect((await scan()).code).toBe('too-fast');
    vi.setSystemTime(Date.now() + 121_000);
    expect((await scan()).ok).toBe(true);
  });

  test('one address can’t use up everybody’s money, whatever its scans really cost', async () => {
    const budget = budgetWith({ AI_USD_PER_DAY: '5' });
    let scans = 0;
    for (let n = 0; n < 100; n++) {
      const { ok, ticket, code } = await budget.reserve({ device: device(n), ip: '1.1.1.1' });
      if (!ok) expect(code).toBe('device-limit');
      else {
        scans += 1;
        await budget.settle(ticket, { usd: 0.05 });
      }
    }
    expect(scans).toBe(10);
    expect((await budget.reserve({ device: device(1), ip: '2.2.2.2' })).ok).toBe(true);
  });

  test('stops everyone at the day’s number of scans, even if they were free', async () => {
    const budget = budgetWith({ SCANS_PER_DAY: '2' });
    for (let n = 0; n < 2; n++) await budget.settle((await budget.reserve(who)).ticket, { usd: 0 });
    expect((await budget.reserve({ device: device(2), ip: '2.2.2.2' })).code).toBe('daily-limit');
  });

  test('settling replaces the estimate with the real cost, once', async () => {
    const budget = budgetWith({ EST_USD_PER_SCAN: '0.01' });
    const { ticket } = await budget.reserve(who);
    expect((await budget.status()).usd).toBe(0.01);
    await budget.settle(ticket, { usd: 0.002 });
    await budget.settle(ticket, { usd: 0.002 });
    await budget.settle('no such ticket', { usd: 4 });
    expect(await budget.status()).toMatchObject({ day: '2026-12-06', scans: 1, usd: 0.002, usdLimit: 5 });
  });

  test('an unknown cost keeps the estimate', async () => {
    const budget = budgetWith({});
    for (const usd of [NaN, undefined]) await budget.settle((await budget.reserve(who)).ticket, { usd });
    expect((await budget.status()).usd).toBe(0.02);
  });

  test('a scan that finishes after midnight is not charged to the new day', async () => {
    const budget = budgetWith({});
    const { ticket } = await budget.reserve(who);
    vi.setSystemTime(new Date('2026-12-07T00:00:01Z'));
    await budget.settle(ticket, { usd: 0.5 });
    expect((await budget.status()).usd).toBe(0);
  });
});

describe('what can be stored for free', () => {
  test('is limited by address, until midnight', async () => {
    const budget = budgetWith({});
    for (let n = 0; n < 20; n++) expect(await budget.take('vaults', '1.1.1.1')).toBe(true);
    expect(await budget.take('vaults', '1.1.1.1')).toBe(false);
    expect(await budget.take('vaults', '2.2.2.2')).toBe(true);
    expect(await budget.take('links', '1.1.1.1')).toBe(true);
    vi.setSystemTime(new Date('2026-12-07T00:00:01Z'));
    expect(await budget.take('vaults', '1.1.1.1')).toBe(true);
  });

  test('is limited in all, and what doesn’t fit isn’t counted', async () => {
    const budget = budgetWith({});
    for (let n = 0; n < 40; n++) expect(await budget.take('records', `1.1.1.${n}`, 50_000)).toBe(true);
    expect(await budget.take('records', '2.2.2.2', 1)).toBe(false);
    expect((await budget.status()).records).toBe(2_000_000);
  });

  test('a backup can always save a few cards, whoever has used up the rest', async () => {
    const budget = budgetWith({});
    for (let n = 0; n < 40; n++) await budget.take('records', `1.1.1.${n}`, 50_000, `vault${n}`);
    expect(await budget.take('records', '1.1.1.1', 1000, 'mine')).toBe(true);
    expect(await budget.take('records', '1.1.1.1', 1, 'mine')).toBe(false);
    expect(await budget.take('records', '1.1.1.1', 1, 'theirs')).toBe(true);
  });

  test('a whole IPv6 /48 is one visitor', async () => {
    const budget = budgetWith({});
    for (let n = 0; n < 20; n++) expect(await budget.take('links', `2001:db8:1:${n.toString(16)}00::/56`)).toBe(true);
    expect(await budget.take('links', '2001:db8:1:ff00::/56')).toBe(false);
    expect(await budget.take('links', '2001:db8:2:ff00::/56')).toBe(true);
  });
});

test('the day’s report has totals, and nobody’s address or device', async () => {
  const budget = budgetWith({});
  await budget.reserve({ device: device(1), ip: '1.1.1.1' });
  for (const result of ['sure', 'sure', 'unread']) await budget.note(result);
  await budget.take('links', '1.1.1.1');
  expect(await budget.status()).toEqual({ day: '2026-12-06', scans: 1, usd: 0.01, usdLimit: 5, results: { sure: 2, unread: 1 }, vaults: 0, records: 0, links: 1, emails: 0 });
});

test('in production nobody scans while the counter can’t be reached', async () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  const down = { idFromName: () => 'id', get: () => ({ reserve: () => Promise.reject(new Error('overloaded')), settle: () => Promise.reject(new Error('overloaded')), take: () => Promise.reject(new Error('overloaded')), note: () => Promise.reject(new Error('overloaded')) }) };
  for (const env of [{ BUDGET: down }, {}]) {
    const { budget } = cloudflareServices(env, {});
    expect(await budget.reserve({ device: device(1), ip: '1.1.1.1' })).toEqual({ ok: false, code: 'daily-limit', retryAfter: 60 });
    await budget.settle('ticket', { usd: 1 });
    await budget.note('sure');
    expect(await budget.take('vaults', '1.1.1.1')).toBe(false);
  }
  quiet.mockRestore();
});
