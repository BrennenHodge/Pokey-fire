import { describe, expect, it } from 'vitest';
import { canUse, isPro } from '../src/pro';
import { CONDITIONS, priceOf } from '../src/value/condition';
import { CHANNELS, channelById, postage, settle } from '../src/value/fees';
import { GRADERS, tierById, worthGrading } from '../src/value/grading';
import { toItem } from '../src/store/records';
import { movers, suggest, triage, unpriced } from '../src/value/insights';
import { bestWayToSell } from '../src/value/sell';
import { setProgress, startedSets } from '../src/value/sets';
import { buyOffers, offerPercent, stackTotal, tradeBalance } from '../src/value/trade';

const option = (result, id) => result.options.find((o) => o.id === id);
const item = (patch) => ({ id: 'x', cardId: 'base1-4', setId: 'base1', number: '4', condition: 'NM', grade: null, quantity: 1, price: 5, previousPrice: null, manualPrice: null, finish: 'holofoil', ...patch });

describe('fee and grading tables', () => {
  it('give every entry a source and a date', () => {
    for (const row of [...CHANNELS, ...GRADERS]) {
      expect(row.sourceUrl, row.id).toMatch(/^https:\/\//);
      expect(row.lastVerified, row.id).toMatch(/^\d{4}-\d\d-\d\d$/);
      expect(['official', 'reported', 'estimate']).toContain(row.verified);
    }
  });

  it('have unique ids, and tiers in price order so the next tier up is really next', () => {
    const ids = [...CHANNELS.map((c) => c.id), ...GRADERS.flatMap((g) => g.tiers.map((t) => t.id))];
    expect(new Set(ids).size).toBe(ids.length);
    for (const g of GRADERS) expect(g.tiers.map((t) => t.price)).toEqual(g.tiers.map((t) => t.price).sort((a, b) => a - b));
  });
});

describe('settle', () => {
  it('charges eBay fees on the buyer total, tax included, plus the per-order fee', () => {
    const r = settle(channelById('ebay'), { each: 100 });
    expect(r.fees.map((f) => f.amount)).toEqual([14.31, 0.4]);
    expect(r.shipping).toBe(6.5);
    expect(r.net).toBe(78.79);
  });

  it('uses the small per-order fee up to $10 and the low rate above $7,500', () => {
    expect(settle(channelById('ebay'), { each: 10 }).fees[1].amount).toBe(0.3);
    expect(settle(channelById('ebay'), { each: 10.01 }).fees[1].amount).toBe(0.4);
    // $10,000 + 8% tax = $10,800: 13.25% of 7,500 plus 2.35% of 3,300
    expect(settle(channelById('ebay'), { each: 10000 }).fees[0].amount).toBe(1071.3);
  });

  it('caps the TCGplayer fee per copy', () => {
    expect(settle(channelById('tcgplayer'), { each: 2000, quantity: 2 }).fees[0].amount).toBe(150);
  });
});

describe('postage', () => {
  it('sends cheap cards in an envelope and dear ones tracked, then insured, then signed', () => {
    expect(postage({ each: 5 })).toEqual({ amount: 1.12, method: 'envelope' });
    expect(postage({ each: 20.01 }).method).toBe('tracked');
    expect(postage({ each: 150 }).method).toBe('insured');
    expect(postage({ each: 750 }).method).toBe('signed');
    expect(postage({ each: 750 }).amount).toBeGreaterThan(postage({ each: 700 }).amount);
  });

  it('never puts a slab, a thick stack or a $60 order in an envelope', () => {
    expect(postage({ each: 5, graded: true }).method).toBe('tracked');
    expect(postage({ each: 1, quantity: 25 }).method).toBe('tracked');
    expect(postage({ each: 15, quantity: 4 }).method).toBe('tracked');
  });
});

describe('bestWayToSell', () => {
  it('never offers a way that leaves nothing', () => {
    for (const price of [0.01, 0.4, 1, 1.99, 2, 5, 25, 250, 5000]) {
      for (const graded of [false, true]) {
        for (const o of bestWayToSell({ price, graded }).options) expect(typeof o.net === 'number' ? o.net : o.net.low).toBeGreaterThan(0);
      }
    }
  });

  it('tells you not to sell a 40 cent card by itself', () => {
    const r = bestWayToSell({ price: 0.4 });
    expect(r.best).toBeNull();
    expect(option(r, 'ebay')).toBeUndefined();
    expect(r.recommendation).toMatch(/bundle/i);
  });

  it('suggests a bundle for a stack of cheap copies', () => {
    const r = bestWayToSell({ price: 1.5, quantity: 20 });
    expect(r.best).toBeNull();
    expect(r.recommendation).toMatch(/one bundle/);
  });

  it('sends a $5 card to a shop rather than chasing cents online', () => {
    const r = bestWayToSell({ price: 5 });
    expect(r.best).toBe('shop-cash');
  });

  it('sends a $500 card to a marketplace, posted insured', () => {
    const r = bestWayToSell({ price: 500 });
    expect(r.best).toBe('tcgplayer');
    expect(option(r, 'tcgplayer').notes.join(' ')).toMatch(/insured/);
  });

  it('says what the biggest payout is when it recommends something easier', () => {
    const r = bestWayToSell({ price: 30 });
    const net = (o) => (typeof o.net === 'number' ? o.net : (o.net.low + o.net.high) / 2);
    const top = Math.max(...r.options.filter((o) => o.payout === 'cash').map(net));
    if (top - net(option(r, r.best)) >= 1) expect(r.recommendation).toMatch(/more work/);
  });

  it('only offers consignment for graded cards over $250, and never TCGplayer for slabs', () => {
    const slab = bestWayToSell({ price: 400, graded: true });
    expect(option(slab, 'fanatics-collect')).toBeDefined();
    expect(option(slab, 'tcgplayer')).toBeUndefined();
    expect(option(bestWayToSell({ price: 400 }), 'fanatics-collect')).toBeUndefined();
    expect(option(bestWayToSell({ price: 200, graded: true }), 'psa-vault')).toBeUndefined();
  });

  it('shows Cardmarket in Europe only, and no US marketplaces there', () => {
    expect(option(bestWayToSell({ price: 50 }), 'cardmarket')).toBeUndefined();
    const eu = bestWayToSell({ price: 50, region: 'EU' });
    expect(option(eu, 'cardmarket')).toBeDefined();
    expect(option(eu, 'ebay')).toBeUndefined();
  });

  it('gives shops and shows a range, and never recommends store credit as the best', () => {
    const r = bestWayToSell({ price: 100 });
    expect(option(r, 'shop-cash').net).toEqual({ low: 50, high: 65 });
    for (const price of [3, 10, 100, 1000]) expect(bestWayToSell({ price }).best).not.toBe('shop-credit');
  });

  it('warns about worn cards without discounting them twice', () => {
    const worn = bestWayToSell({ price: 40, condition: 'HP' });
    expect(option(worn, 'ebay').net).toBe(option(bestWayToSell({ price: 40 }), 'ebay').net);
    expect(option(worn, 'shop-cash').notes.join(' ')).toMatch(/worn/);
  });

  it('copes with no price and odd quantities', () => {
    for (const price of [null, undefined, 0, NaN, -3]) expect(bestWayToSell({ price }).options).toEqual([]);
    expect(bestWayToSell({ price: 50, quantity: 0 }).options).toEqual(bestWayToSell({ price: 50 }).options);
  });
});

describe('priceOf', () => {
  const effectivePrice = (x) => priceOf(x).price;

  it('takes the owner price, then the graded value, then market x condition', () => {
    const base = { marketPrice: 100, condition: 'LP', manualPrice: null, grade: null };
    expect(effectivePrice(base)).toBe(75);
    expect(effectivePrice({ ...base, manualPrice: 12.5, grade: { company: 'PSA', value: '10' }, gradedPrice: 400 })).toBe(12.5);
    expect(effectivePrice({ ...base, grade: { company: 'PSA', value: '10' }, gradedPrice: 400 })).toBe(400);
    expect(priceOf({ ...base, grade: { company: 'PSA', value: '10' } })).toEqual({ price: 100, estimate: true, basis: 'ungraded' });
  });

  it('keeps zero, and says null rather than guess', () => {
    expect(effectivePrice({ manualPrice: 0, marketPrice: 9 })).toBe(0);
    expect(effectivePrice({ marketPrice: null })).toBeNull();
    expect(effectivePrice({ marketPrice: NaN, manualPrice: undefined })).toBeNull();
  });

  it('flags anything but Near Mint as an estimate, and treats an unknown condition as Near Mint', () => {
    for (const c of CONDITIONS) expect(priceOf({ marketPrice: 10, condition: c.key }).estimate).toBe(c.key !== 'NM');
    expect(priceOf({ marketPrice: 10, condition: '???' })).toEqual({ price: 10, estimate: false, basis: 'market' });
    expect(priceOf({ marketPrice: 10, condition: 'NM', priceEstimate: true }).estimate).toBe(true);
  });
});

describe('worthGrading', () => {
  it('gives only the break-even price when graded prices are unknown', () => {
    const r = worthGrading({ raw: 50 });
    expect(r.verdict).toBeNull();
    expect(r.expectedValue).toBeNull();
    expect(r.tier.id).toBe('psa-value');
    expect(r.cost).toBe(47.99);
    expect(r.why).toContain(`$${r.breakEven10}`);
    // It really is the break-even: a dollar less loses, this much doesn't.
    const left = (each, graded) => settle(channelById('ebay'), { each, graded }).net;
    expect(left(r.breakEven10, true) - r.cost).toBeGreaterThanOrEqual(left(50, false));
    expect(left(r.breakEven10 - 1, true) - r.cost).toBeLessThan(left(50, false));
  });

  it('moves up a tier when the graded card would be worth too much for the cheap one', () => {
    expect(worthGrading({ raw: 50, psa10: 800 }).tier.id).toBe('psa-standard');
    const r = worthGrading({ raw: 480 });
    expect(r.breakEven10).toBeGreaterThan(500);
    expect(r.tier.id).toBe('psa-standard');
    expect(worthGrading({ raw: 50, psa10: 800, tier: 'cgc-economy' }).tier.id).toBe('cgc-economy');
    expect(worthGrading({ raw: 50, psa10: 1200, tier: 'cgc-economy' }).tier.id).toBe('cgc-standard');
  });

  it('says no when even a 10 does not pay, yes when a 9 already does, maybe in between', () => {
    expect(worthGrading({ raw: 20, psa10: 40, psa9: 22 }).verdict).toBe('no');
    expect(worthGrading({ raw: 50, psa10: 400, psa9: 200 }).verdict).toBe('yes');
    const maybe = worthGrading({ raw: 50, psa10: 300, psa9: 60 });
    expect(maybe.verdict).toBe('maybe');
    expect(maybe.why).toMatch(/\d+% chance/);
  });

  it('counts the cheaper tier a 9 would be billed at', () => {
    const r = worthGrading({ raw: 50, psa10: 800, psa9: 220 });
    expect(r.tier.id).toBe('psa-standard');
    const left = (each, graded) => settle(channelById('ebay'), { each, graded }).net;
    const gain = left(220, true) - worthGrading({ raw: 50 }).cost - left(50, false);
    expect(r.why).toBe(`Even a 9 would leave you about $${Math.round(gain)} better off.`);
  });

  it('uses the chance of a 10 when it is known', () => {
    const at = (gemRate) => worthGrading({ raw: 50, psa10: 300, psa9: 60, gemRate });
    expect(at(0.9).verdict).toBe('yes');
    expect(at(0).verdict).toBe('no');
    expect(at(0.9).expectedValue).toBeGreaterThan(at(0.5).expectedValue);
    expect(at(5).expectedValue).toBe(at(1).expectedValue);
  });

  it('handles missing prices, unknown tiers and channels that refuse slabs', () => {
    expect(worthGrading({ raw: null }).verdict).toBeNull();
    expect(worthGrading({ raw: 50, tier: 'nope', sellVia: 'nope' })).toEqual(worthGrading({ raw: 50 }));
    expect(worthGrading({ raw: 50, sellVia: 'tcgplayer' })).toEqual(worthGrading({ raw: 50 }));
    expect(worthGrading({ raw: 0 }).breakEven10).toBeGreaterThan(0);
    expect(worthGrading({ raw: 50000 }).tier.id).toBe('psa-premier');
    expect(tierById('missing')).toBeNull();
  });
});

describe('set progress', () => {
  const set = { id: 'sv1', total: 3, totalAll: 5, counts: { normal: 3, holo: 2, reverse: 3, firstEd: 0 } };
  const own = (number, patch = {}) => item({ cardId: `sv1-${number}`, setId: 'sv1', number, finish: 'normal', ...patch });

  it('counts numbered cards, secret rares and finishes separately', () => {
    const p = setProgress(set, [own('1'), own('1', { finish: 'reverse-holofoil', quantity: 3 }), own('2', { variant: 'tp-1-holofoil' }), own('4'), own('TG1'), own('3', { quantity: 0 })]);
    expect(p.numbered).toEqual({ owned: 2, total: 3, percent: 66, complete: false });
    expect(p.all.owned).toBe(4);
    expect(p.master).toMatchObject({ owned: 5, total: 8 });
    expect(p.missing).toBe(1);
  });

  it('counts lettered cards when the whole set is lettered', () => {
    const tg = { id: 'tg', total: 2, totalAll: 2, counts: { holo: 2 } };
    expect(setProgress(tg, [item({ cardId: 'tg-TG01', setId: 'tg', number: 'TG01' })]).numbered.owned).toBe(1);
  });

  it('never shows more than 100%, and survives a set with no counts', () => {
    const p = setProgress({ id: 'sv1', total: 1 }, [own('1'), own('2')]);
    expect(p.numbered).toMatchObject({ owned: 1, percent: 100, complete: true });
    expect(p.master).toBeNull();
  });

  it('gives no master count where the catalogue counts every print run, and skips cards typed in by hand', () => {
    const base = { id: 'sv1', total: 3, totalAll: 3, counts: { normal: 9, holo: 2, reverse: 0, firstEd: 3 } };
    const p = setProgress(base, [own('1'), own('2', { cardId: null })]);
    expect(p.master).toBeNull();
    expect(p.all.owned).toBe(1);
  });

  it('counts every card in a set with no printed count', () => {
    const p = setProgress({ id: 'sv1', total: null, totalAll: 99, counts: { normal: 0, holo: 0, reverse: 0, firstEd: 0 } }, [own('1'), own('A7')]);
    expect(p.numbered).toMatchObject({ owned: 2, total: 99 });
    expect(p.missing).toBe(97);
    expect(p.master).toBeNull();
  });

  it('lists started sets, closest to complete first', () => {
    const other = { id: 'sv2', total: 100, totalAll: 100 };
    const untouched = { id: 'sv3', total: 10, totalAll: 10 };
    const rows = startedSets([other, untouched, set], [own('1'), own('2'), item({ cardId: 'sv2-1', setId: 'sv2', number: '1' })]);
    expect(rows.map((r) => r.set.id)).toEqual(['sv1', 'sv2']);
  });
});

describe('insights', () => {
  it('ranks movers by dollars across copies and ignores noise', () => {
    const { gainers, losers } = movers([
      item({ id: 'a', price: 12, previousPrice: 10, quantity: 1 }),
      item({ id: 'b', price: 3, previousPrice: 2, quantity: 10 }),
      item({ id: 'c', price: 5, previousPrice: 9 }),
      item({ id: 'd', price: 5.1, previousPrice: 5 }),
      item({ id: 'e', price: 50, previousPrice: null }),
      item({ id: 'f', price: null, previousPrice: 5 }),
      item({ id: 'g', price: 2, previousPrice: 0 }),
    ]);
    expect(gainers.map((m) => m.item.id)).toEqual(['b', 'a', 'g']);
    expect(gainers[1]).toMatchObject({ change: 2, percent: 20 });
    expect(gainers[2].percent).toBeNull();
    expect(losers.map((m) => m.item.id)).toEqual(['c']);
  });

  it('sees no move in a worn card whose market price stayed put', () => {
    const worn = toItem({ id: 'w', fields: { name: 'Worn', condition: 'MP', marketPrice: 40, previousPrice: 40 }, updatedAt: 1, priceAt: 1, counts: { d: { n: 1, v: 1 } } });
    expect(worn).toMatchObject({ price: 20, previousPrice: 20 });
    expect(movers([worn])).toEqual({ gainers: [], losers: [] });
  });

  it('finds unpriced cards, but a zero price is a price', () => {
    expect(unpriced([item({ price: null }), item({ price: 0 }), item({ price: 4 })])).toHaveLength(1);
  });

  it('sorts cards into what to do with them', () => {
    const groups = triage([
      item({ id: 'bulk', price: 0.2, quantity: 40 }),
      item({ id: 'keep', price: 4 }),
      item({ id: 'sell', price: 15 }),
      item({ id: 'grade', price: 120 }),
      item({ id: 'worn', price: 120, condition: 'MP' }),
      item({ id: 'slab', price: 300, grade: { company: 'PSA', value: '9' } }),
      item({ id: 'none', price: null }),
      item({ id: 'unsure', price: 500, needsCheck: true }),
      item({ id: 'gone', price: 500, quantity: 0 }),
    ]);
    const ids = (key) => groups[key].items.map((r) => r.item.id);
    expect(ids('bulk')).toEqual(['bulk']);
    expect(ids('keep')).toEqual(['keep']);
    expect(ids('sell')).toEqual(['slab', 'worn', 'sell']);
    expect(ids('grade')).toEqual(['grade']);
    expect(ids('check').sort()).toEqual(['none', 'unsure']);
    expect(groups.bulk).toMatchObject({ cards: 40, value: 8 });
    for (const g of Object.values(groups)) for (const row of g.items) expect(row.reason).toBeTruthy();
  });

  it('suggests trading spare copies of middling cards', () => {
    expect(suggest(item({ price: 4, quantity: 3 })).reason).toMatch(/trade/);
  });
});

describe('trades and shows', () => {
  it('adds up a stack and counts what has no price', () => {
    expect(stackTotal([{ price: 1.1, quantity: 3 }, { price: 2 }, { price: null, quantity: 2 }])).toEqual({ total: 5.3, cards: 6, unpriced: 2 });
    expect(stackTotal([])).toEqual({ total: 0, cards: 0, unpriced: 0 });
  });

  it('works out offers both ways', () => {
    expect(buyOffers(200, [60, 75])).toEqual([{ percent: 60, amount: 120 }, { percent: 75, amount: 150 }]);
    expect(offerPercent(200, 130)).toBe(65);
    expect(offerPercent(0, 10)).toBeNull();
  });

  it('balances a trade with cash', () => {
    const up = tradeBalance([{ price: 80 }], [{ price: 100 }]);
    expect(up).toMatchObject({ difference: 20, even: false, cashFrom: 'you', cash: 20 });
    expect(tradeBalance([{ price: 100 }], [{ price: 80 }])).toMatchObject({ cashFrom: 'them', cash: 20 });
    expect(tradeBalance([{ price: 100 }], [{ price: 98 }])).toMatchObject({ even: true, cash: 0, cashFrom: null });
    expect(tradeBalance([{ price: 100 }], [{ price: 80 }], { yourPercent: 80 }).even).toBe(true);
    expect(tradeBalance([{ price: null }], [{ price: 80 }]).text).toMatch(/1 card has no price/);
  });
});

describe('pro', () => {
  it('unlocks everything while billing is off', () => {
    expect(isPro()).toBe(true);
    expect(canUse('history')).toBe(true);
    expect(canUse('anything')).toBe(true);
  });
});
