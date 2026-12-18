// What the card page says about prices, and which saved copy it's about.
import { describe as group, expect, test } from 'vitest';
import { byKept, cardmarketRows, changeText, dayText, describe, gainOn, lastChange, outOfDate, pageState, parseMoney, priceKind, priceLine, priceNote, rangeText, roughly, savedVariant, sourceText } from '../src/card/cardPage.js';

const now = new Date('2026-12-06T12:00:00');
const asOf = '2026-12-06T18:00:00';
const variant = (key, price, more) => ({ key, legacyKeys: [], label: key, finish: 'holofoil', firstEdition: false, shadowless: false, stamped: false, price, source: 'tcgplayer', basis: 'market', estimate: false, asOf, tcgplayer: { market: price, low: 1, mid: 2, high: 3 }, cardmarket: null, ...more });
const copy = (id, variantKey, more) => ({ id, cardId: 'base1-4', name: 'Charizard', variant: variantKey, variantLabel: variantKey, condition: 'NM', grade: null, quantity: 1, price: 10, marketPrice: 10, priceSource: 'tcgplayer', priceAsOf: asOf, ...more });

const market = variant('tp-1-holofoil', 961.06, { legacyKeys: ['holofoil'] });
const first = variant('tp-2-1st-edition-holofoil', 100000, { firstEdition: true, basis: 'mid', estimate: true, tcgplayer: { market: null, low: 100000, mid: 100000, high: 100000 } });
const euro = variant('cm-9', 430.1, { source: 'cardmarket', basis: 'trend', estimate: true, stamped: true, tcgplayer: null, asOf: '2026-12-05T18:00:00' });
const variants = [market, first, euro];

group('prices', () => {
  test('say where they come from and when', () => {
    expect(priceLine(variant('a', 12.3), now)).toBe('$12.30 · TCGplayer market · Dec 6');
    expect(priceLine(euro, now)).toBe('About $430.10 · Cardmarket, converted · Dec 5');
    expect(priceLine(variant('a', null), now)).toBe('No price yet');
    expect(priceLine(null, now)).toBe('No price yet');
    expect(sourceText(market, { now, brief: true })).toBe('TCGplayer · Dec 6');
  });
  test('never pass off an asking price as a sale', () => {
    expect(priceKind(first)).toBe('asking');
    expect(priceLine(first, now)).toBe('Asking $100,000.00 · TCGplayer · Dec 6');
    expect(priceNote(first)).toMatch(/not what it sells for/);
    expect([market, euro, variant('x', null)].map(priceKind)).toEqual(['market', 'converted', 'none']);
    expect(priceNote(market)).toBeNull();
    expect(priceNote({ ...euro, firstEdition: 'mixed' })).toMatch(/1st Edition and regular/);
  });
  test('give the range they are listed for', () => {
    expect(rangeText(variant('a', 5, { tcgplayer: { low: 517.13, high: 3499.1 } }))).toBe('Listed for $517.13 to $3,499.10');
    expect(rangeText(variant('a', 5, { tcgplayer: { low: 4, high: null } }))).toBe('Listed from $4.00');
    expect(rangeText(first)).toBeNull();
    expect(rangeText(euro)).toBeNull();
  });
});

group('the printing showing', () => {
  const state = (more) => {
    const { selected, current, changeable } = pageState({ variants, ...more });
    return [selected?.key ?? null, current?.id ?? null, changeable?.id ?? null];
  };
  test('for a card not owned is the suggested one, or the ordinary one', () => {
    expect(state()).toEqual([market.key, null, null]);
    expect(state({ suggested: first.key })).toEqual([first.key, null, null]);
    expect(state({ pick: euro.key })).toEqual([euro.key, null, null]);
    expect(state({ variants: [] })).toEqual([null, null, null]);
    // Only a 1st Edition is listed: better than showing nothing.
    expect(state({ variants: [first] })).toEqual([first.key, null, null]);
  });
  test('for a saved copy is its own, even under an old key', () => {
    expect(state({ copies: [copy('a', first.key)], focusId: 'a' })).toEqual([first.key, 'a', null]);
    expect(state({ copies: [copy('a', 'holofoil')], focusId: 'a' })).toEqual([market.key, 'a', null]);
    expect(state({ copies: [copy('a', first.key)] })).toEqual([first.key, 'a', null]);
    // Saved before its prices were known: it's taken to be the ordinary one.
    expect(state({ copies: [copy('a', null)], focusId: 'a' })).toEqual([market.key, 'a', null]);
  });
  test('that isn’t owned offers to change the copy that is', () => {
    expect(state({ copies: [copy('a', market.key)], focusId: 'a', pick: first.key })).toEqual([first.key, null, 'a']);
    expect(state({ copies: [copy('a', market.key)], suggested: first.key })).toEqual([first.key, null, 'a']);
  });
  test('picks out the right copy among several', () => {
    const copies = [copy('a', market.key), copy('b', market.key, { condition: 'LP' }), copy('c', first.key)];
    expect(state({ copies, focusId: 'b' })).toEqual([market.key, 'b', null]);
    expect(state({ copies, focusId: 'b', pick: first.key })).toEqual([first.key, 'c', null]);
  });
  test('works offline, with a printing that is gone, and for a card not in the catalogue', () => {
    const copies = [copy('a', market.key), copy('c', first.key)];
    expect(state({ variants: [], copies, focusId: 'c' })).toEqual([first.key, 'c', null]);
    expect(state({ copies: [copy('a', 'tp-77-normal')], focusId: 'a' })).toEqual(['tp-77-normal', 'a', null]);
    expect(state({ variants: [], copies: [copy('m', null, { cardId: null, manual: true })], focusId: 'm' })).toEqual([null, 'm', null]);
  });
  test('stays after the last copy is removed offline', () => {
    expect(state({ variants: [], removed: copy('a', first.key) })).toEqual([first.key, null, null]);
  });
});

test('a saved copy’s own price stands in when there’s no connection', () => {
  expect(priceLine(savedVariant(copy('a', 'x', { marketPrice: 5 })), now)).toBe('$5.00 · TCGplayer · Dec 6');
  // Worn: the copy's price is an estimate, but the Near Mint price isn't.
  expect(priceKind(savedVariant(copy('a', 'x', { condition: 'LP', priceEstimate: true })))).toBe('market');
  expect(priceLine(savedVariant(copy('a', 'x', { priceSource: 'manual', priceAsOf: null })), now)).toBe('$10.00 · Saved price');
  expect(savedVariant(null)).toBeNull();
});

test('fresh prices are saved only when they change something', () => {
  expect(outOfDate([copy('a', market.key, { marketPrice: 961.06 })], variants)).toBe(false);
  expect(outOfDate([copy('a', market.key, { marketPrice: 900 })], variants)).toBe(true);
  expect(outOfDate([copy('a', 'holofoil', { marketPrice: 961.06 })], variants)).toBe(true);
  expect(outOfDate([copy('a', 'gone')], variants)).toBe(false);
});

test('a card is described from the best source that knows', () => {
  const card = { name: 'Charizard', number: '4', rarity: null, set: { id: 'base1', name: 'Base Set', total: 102 }, image: 'https://x/high.webp', imageSmall: 'https://x/low.webp' };
  expect(describe(card, { rarity: 'Rare' }, null)).toMatchObject({ name: 'Charizard', rarity: 'Rare', setName: 'Base Set', numberText: '4/102', picture: 'https://x/high.webp', preview: 'https://x/low.webp' });
  expect(describe(null, { name: 'Pikachu', number: 'TG12', setTotal: 30, image: 'https://x/low.webp' })).toMatchObject({ numberText: '#TG12', picture: 'https://x/high.webp', preview: 'https://x/low.webp' });
  expect(describe()).toMatchObject({ name: null, numberText: null });
});

test('changes and gains', () => {
  expect(lastChange({ price: 12, previousPrice: 10 })).toEqual({ amount: 2, percent: 20 });
  expect(lastChange({ price: 12, previousPrice: 12 })).toBeNull();
  expect(lastChange({ price: 12, previousPrice: null })).toBeNull();
  expect(gainOn({ price: 12, paid: 0 })).toEqual({ amount: 12, percent: null });
  expect(changeText({ amount: -1234.5, percent: -12 })).toBe('$1,234.50 (12%)');
  expect(changeText({ amount: 12, percent: null })).toBe('$12.00');
});

test('typed prices', () => {
  expect(['12.50', '$1,234.5', ' 7 ', '.5', '12,50', '1,234', '', null].map(parseMoney)).toEqual([12.5, 1234.5, 7, 0.5, 12.5, 1234, null, null]);
  for (const bad of ['abc', '1.2.3', '-5', '99999999', '1e5', '.']) expect(parseMoney(bad)).toBeNaN();
});

test('ways to sell go by what you keep', () => {
  expect(byKept([{ id: 'a', net: 10 }, { id: 'b', net: { low: 5, high: 30 } }, { id: 'c', net: 20 }]).map((o) => o.id)).toEqual(['c', 'b', 'a']);
  expect([23.6, 4.5, { low: 23.6, high: 28.3 }, { low: 1200.2, high: 1200.4 }].map(roughly)).toEqual(['$24', '$4.50', '$24 to $28', '$1,200']);
});

test('dates leave out this year', () => {
  expect([dayText('2026-12-06', now), dayText('2025-01-02', now), dayText(null), dayText('nonsense')]).toEqual(['Dec 6', 'Jan 2, 2025', null, null]);
});

test('leaves a Cardmarket average that can’t be right out of the list', () => {
  const rows = (euro) => cardmarketRows(euro && { currency: 'EUR', ...euro }).map(([label]) => label);
  expect(rows({ trend: 0.02, avg7: 21, avg30: 20, low: 9 })).toEqual(['7-day average', '30-day average', 'Lowest asked']);
  expect(rows({ trend: 25, avg7: 19, avg30: 20, low: 0.5 })).toEqual(['Trend', '7-day average', '30-day average', 'Lowest asked']);
  expect(rows({ trend: 3 })).toEqual(['Trend']);
  expect(cardmarketRows(null)).toEqual([]);
});
