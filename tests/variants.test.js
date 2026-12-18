import { describe, expect, it } from 'vitest';
import { buildVariants, packPrinting, printingsOf, unpackPrinting } from '../server/src/prices/printings.js';
import { defaultVariant, findVariant, needsChoice, suggestVariant } from '../shared/variants.js';

const entry = (type, tcgplayer, cardmarket, extra = {}) => ({ type, size: 'standard', thirdParty: { tcgplayer, cardmarket }, ...extra });
const none = () => null;
const price = (market, low = null, mid = null) => [market, low, mid, null];
// prices: { productId: { finishKey: [market, low, mid, high] } }; euros: { cardmarketId: row }
const source = (prices = {}, euros = {}) => ({
  tcgplayer: (id) => (prices[id] ? { asOf: '2026-12-06T20:00:00.000Z', prices: prices[id] } : null),
  cardmarket: (id) => (euros[id] ? { asOf: '2026-12-05T20:00:00.000Z', row: euros[id] } : null),
  eurUsd: 1.1,
});
const euro = (trend, holoTrend = null) => [trend, trend, trend, null, holoTrend, holoTrend, holoTrend, null];
const labels = (variants) => Object.fromEntries(variants.map((v) => [v.label, v.price]));

// Dipplin, Prismatic Evolutions 010
const dipplin = [
  entry('normal', 610365, 805399),
  entry('reverse', 610365, 805399),
  entry('reverse', 610544, 806424, { foil: 'pokeball' }),
  entry('reverse', 610645, 806425, { foil: 'masterball' }),
];
const dipplinPrices = {
  610365: { normal: price(0.19), 'reverse-holofoil': price(0.22) },
  610544: { holofoil: price(0.39) },
  610645: { holofoil: price(2.79) },
};

// Pikachu, Base Set 58
const pikachu = [
  entry('normal', 42402, 273753, { subtype: 'unlimited' }),
  entry('normal', 107055, 660169, { subtype: 'shadowless', stamp: ['1st-edition'] }),
  entry('normal', 107055, 660169, { subtype: 'shadowless' }),
  entry('normal', undefined, undefined, { subtype: '1999-2000-copyright' }),
  { ...entry('normal', undefined, 362859), size: 'jumbo' },
  entry('normal', undefined, 275586, { subtype: 'unlimited', stamp: ['poketour-99'] }),
];
const pikachuPrices = { 42402: { normal: price(7.87) }, 107055: { '1st-edition': price(208.9), unlimited: price(59.78) } };
const pikachuVariants = () => buildVariants(printingsOf(pikachu), source(pikachuPrices, { 660169: euro(200), 362859: euro(13), 275586: euro(398.2) }));

describe('building variants', () => {
  it('gives every product and finish its own variant', () => {
    const variants = buildVariants(printingsOf(dipplin), source(dipplinPrices));
    expect(labels(variants)).toEqual({ Normal: 0.19, 'Reverse Holo': 0.22, 'Poké Ball': 0.39, 'Master Ball': 2.79 });
    expect(variants.map((v) => v.key)).toEqual(['tp-610365-normal', 'tp-610365-reverse-holofoil', 'tp-610544-holofoil', 'tp-610645-holofoil']);
    expect(variants[3]).toMatchObject({ finish: 'reverse-holofoil', source: 'tcgplayer', basis: 'market', estimate: false, productId: 610645, asOf: '2026-12-06T20:00:00.000Z', market: 2.79 });
  });

  it('separates Shadowless and 1st Edition, and leaves jumbo cards out', () => {
    const variants = pikachuVariants();
    expect(labels(variants)).toEqual({ Unlimited: 7.87, '1st Edition': 208.9, Shadowless: 59.78, 'PokéTour 99': 438.02 });
    expect(findVariant(variants, 'tp-107055-1st-edition').cardmarket).toBeNull();
  });

  it('marks a Cardmarket price as an estimate in dollars, with the euros beside it', () => {
    const [v] = buildVariants(printingsOf([entry('holo', undefined, 555)]), source({}, { 555: euro(10) }));
    expect(v).toMatchObject({ key: 'cm-555', price: 11, source: 'cardmarket', basis: 'trend', estimate: true, tcgplayer: null, productId: null });
    expect(v.cardmarket).toMatchObject({ currency: 'EUR', trend: 10 });
  });

  it('never blends: an asking price is marked, and a known market price wins', () => {
    const variants = buildVariants(printingsOf(dipplin), source({ 610365: { normal: price(null, 1, 2), 'reverse-holofoil': price(null, 3) } }, { 805399: euro(50) }));
    expect(variants[0]).toMatchObject({ price: 1, basis: 'low', estimate: true, source: 'tcgplayer' });
    expect(variants[1]).toMatchObject({ price: 3, basis: 'low', estimate: true, source: 'tcgplayer' });
  });

  it('doesn’t take one seller’s word for what an expensive card is worth', () => {
    const at = (prices, euros) => buildVariants(printingsOf([entry('holo', 1, 7)]), source({ 1: { holofoil: prices } }, euros))[0];
    expect(at([null, 2332.8, 2332.8, 2332.8])).toMatchObject({ price: null, source: null });
    expect(at([null, 2332.8, 2332.8, 2332.8], { 7: euro(334) })).toMatchObject({ price: 367.4, source: 'cardmarket' });
    expect(at([null, 3, 3, 3])).toMatchObject({ price: 3, basis: 'low', estimate: true });
    expect(at([null, 90, 400, 900])).toMatchObject({ price: 90, basis: 'low', estimate: true });
    expect(at([null, 18500, 39500, 40000], { 7: euro(3000) })).toMatchObject({ price: 3300, source: 'cardmarket', basis: 'trend' });
  });

  it('marks a market price that every seller is far above', () => {
    const at = (...prices) => buildVariants(printingsOf([entry('holo', 1, 7)]), source({ 1: { holofoil: prices } }))[0];
    expect(at(100, 180, 200, 900)).toMatchObject({ price: 100, basis: 'market', estimate: true });
    expect(at(100, 120, 200, 900)).toMatchObject({ price: 100, estimate: false });
    expect(at(1, 2, 3, 4).estimate).toBe(false); // pennies
  });

  it('has no price rather than a made-up one', () => {
    const [v] = buildVariants(printingsOf(dipplin), { ...source({ 610365: { normal: price(null) } }, { 805399: euro(5) }), eurUsd: null });
    expect(v).toMatchObject({ price: null, source: null, basis: null });
  });

  it('never gives two variants the same label', () => {
    const twins = [entry('normal', 1, 10), entry('holo', 2, 20, { stamp: ['staff'] }), entry('holo', 3, 30, { stamp: ['staff'] })];
    const variants = buildVariants(printingsOf(twins), source({ 1: { normal: price(1) }, 2: { holofoil: price(2) }, 3: { holofoil: price(3) } }));
    expect(variants.map((v) => v.label)).toEqual(['Normal', 'Staff', 'Staff (version 2)']);
    expect(variants[1].stamped).toBe(true);
  });

  it('survives being packed into the catalogue', () => {
    for (const p of printingsOf(pikachu)) expect(unpackPrinting(JSON.parse(JSON.stringify(packPrinting(p))))).toEqual(p);
  });

  it('drops a product id that was rejected, and the Cardmarket id beside it', () => {
    const list = printingsOf([entry('holo', 99, 7)], { productFor: none });
    expect(list).toEqual([]);
  });
});

describe('keys saved by older versions', () => {
  it('finds the ordinary finish by its bare name', () => {
    const variants = buildVariants(printingsOf(dipplin), source(dipplinPrices));
    expect(findVariant(variants, 'reverse-holofoil').key).toBe('tp-610365-reverse-holofoil');
    expect(findVariant(variants, 'holofoil')).toBeNull();
  });

  it('turns the old blended Shadowless price into Shadowless, not 1st Edition', () => {
    expect(findVariant(pikachuVariants(), 'cm-660169').label).toBe('Shadowless');
  });

  it('keeps up when TCGplayer starts or stops pricing a card', () => {
    const list = printingsOf([entry('holo', 5, 7)]);
    const euros = { 7: euro(10) };
    const before = buildVariants(list, source({}, euros));
    const after = buildVariants(list, source({ 5: { holofoil: price(12) } }, euros));
    expect(findVariant(after, before[0].key)).toMatchObject({ key: 'tp-5-holofoil', price: 12 });
    expect(findVariant(before, after[0].key)).toMatchObject({ key: 'cm-7', price: 11 });
  });

  it('copes with nothing', () => {
    expect(findVariant([], 'x')).toBeNull();
    expect(findVariant(undefined, 'x')).toBeNull();
    expect(findVariant(pikachuVariants(), null)).toBeNull();
  });
});

describe('choosing a variant', () => {
  it('defaults to the cheapest ordinary printing', () => {
    expect(defaultVariant(pikachuVariants()).label).toBe('Unlimited');
    expect(defaultVariant(buildVariants(printingsOf(dipplin), source(dipplinPrices))).label).toBe('Normal');
  });

  it('defaults to a 1st Edition only when that is the safe guess', () => {
    const lugia = printingsOf([entry('holo', 86903, 1), entry('holo', 86903, 1, { stamp: ['1st-edition'] })]);
    const unpriced = buildVariants(lugia, source({ 86903: { '1st-edition-holofoil': price(1300), 'unlimited-holofoil': price(null) } }));
    expect(defaultVariant(unpriced)).toMatchObject({ label: 'Unlimited Holo', price: null });
    // Printed only as a 1st Edition.
    expect(defaultVariant(unpriced.filter((v) => v.firstEdition))).toMatchObject({ label: '1st Edition Holo', price: 1300 });
    // Nobody has bought the other lately, and the sellers ask more.
    const at = (first, unlimited) => defaultVariant(buildVariants(lugia, source({ 86903: { '1st-edition-holofoil': first, 'unlimited-holofoil': unlimited } }))).label;
    expect(at(price(40), price(null, 900, 950))).toBe('1st Edition Holo');
    expect(at(price(1300), price(null, 90, 95))).toBe('Unlimited Holo');
    expect(at(price(40), price(50))).toBe('Unlimited Holo');
  });

  it('takes a suggestion only if it has a price', () => {
    const variants = pikachuVariants();
    expect(defaultVariant(variants, 'cm-660169').label).toBe('Shadowless');
    expect(defaultVariant(variants, 'nonsense').label).toBe('Unlimited');
    expect(defaultVariant([], 'x')).toBeNull();
  });

  it('asks only when the prices really differ', () => {
    const at = (...prices) => prices.map((p) => ({ price: p }));
    expect(needsChoice(at(0.19, 0.22, 2.79))).toBe(true);
    expect(needsChoice(at(0.1, 0.4))).toBe(false); // 30 cents
    expect(needsChoice(at(100, 110))).toBe(false); // 10%
    expect(needsChoice(at(5, null))).toBe(false);
    expect(needsChoice([])).toBe(false);
    // Only the 1st Edition has a price, and it isn't taken to be that.
    const old = [{ key: 'unl', price: null, firstEdition: false }, { key: '1st', price: 40, firstEdition: true }];
    expect(defaultVariant(old).key).toBe('unl');
    expect(needsChoice(old)).toBe(true);
  });

  it('follows what was read off the photo', () => {
    const variants = pikachuVariants();
    const key = (reading) => findVariant(variants, suggestVariant(variants, reading)).label;
    expect(key({ finish: 'normal', first_edition: false, shadowless: false })).toBe('Unlimited');
    expect(key({ finish: 'normal', first_edition: true, shadowless: true })).toBe('1st Edition');
    expect(key({ finish: 'normal', first_edition: false, shadowless: true })).toBe('Shadowless');
    expect(suggestVariant([], { finish: 'normal' })).toBeNull();
  });
});
