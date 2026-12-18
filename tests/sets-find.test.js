import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, test } from 'vitest';
import { buildIndex, cardsInSet } from '../shared/search.js';
import { findCards, findSets, groupSets, inRows, listProgress, ownedCounts, rememberSearch, cardAt, suggestSpelling } from '../src/sets/find.js';
import { costOf, progressLines } from '../src/sets/progress.js';
import { isNumbered } from '../src/value/sets.js';

let en;
let index;
let ja;
beforeAll(() => {
  en = JSON.parse(readFileSync(new URL('../public/data/catalogue-en.json', import.meta.url)));
  ja = JSON.parse(readFileSync(new URL('../public/data/catalogue-ja.json', import.meta.url)));
  index = buildIndex(en);
});
const setOf = (id) => en.sets.find((s) => s.id === id);

test('a list shows every-card progress for a set where you only have secret cards', () => {
  const all = { owned: 2, total: 230 };
  expect(listProgress({ numbered: { owned: 0, total: 203 }, all })).toBe(all);
  const numbered = { owned: 1, total: 203 };
  expect(listProgress({ numbered, all })).toBe(numbered);
});

describe('recent searches', () => {
  test('newest first, once each, without the words typed on the way', () => {
    expect(rememberSearch(null, ' charizard ')).toEqual(['charizard']);
    expect(rememberSearch(['mew', 'Charizard'], 'charizard  ex')).toEqual(['charizard ex', 'mew']);
    expect(rememberSearch(['mew', 'pikachu'], 'Pikachu')).toEqual(['Pikachu', 'mew']);
    expect(rememberSearch(['mew'], 'a')).toEqual(['mew']);
    expect(rememberSearch(Array.from({ length: 8 }, (_, i) => `x${i}`), 'new')).toHaveLength(8);
  });
});

describe('finding sets', () => {
  const ids = (q, options) => findSets(en.sets, q, options).map((s) => s.id);
  test('by name, code or the words in it', () => {
    expect(ids('evolving skies')[0]).toBe('swsh7');
    expect(ids('151')[0]).toBe('sv03.5');
    expect(ids('mew')[0]).toBe('sv03.5');
    expect(ids('skies')).toContain('swsh7');
    expect(ids('scarlet')).toContain('sv03.5');
    expect(ids('pokemon go')[0]).toBe('swsh10.5');
    expect(ids('zzzz')).toEqual([]);
    expect(ids('')).toEqual([]);
  });
  test('strictly, only sets that are plainly meant', () => {
    expect(ids('surging', { strict: true })).toEqual(['sv08']);
    expect(ids('skies', { strict: true })).toEqual([]);
    expect(ids('charizard', { strict: true })).toEqual([]);
    expect(ids('pa', { strict: true })).toEqual([]);
    expect(ids('pok', { strict: true, limit: 2 })).toHaveLength(2);
  });
});

describe('browsing sets', () => {
  test('English sets by series, newest first', () => {
    const groups = groupSets(en);
    expect(groups[0].title).toBe('Mega Evolution');
    expect(groups.flatMap((g) => g.sets)).toHaveLength(en.sets.length);
    for (const { sets } of groups) {
      const dates = sets.map((s) => s.released);
      expect(dates).toEqual([...dates].sort().reverse());
    }
  });
  test('Japanese sets by year, and the undated ones last', () => {
    const groups = groupSets(ja);
    expect(groups.flatMap((g) => g.sets)).toHaveLength(ja.sets.length);
    const years = groups.map((g) => g.title).filter((t) => /^\d{4}$/.test(t));
    expect(years).toEqual([...years].sort().reverse());
    expect(groups.at(-1).title === 'Other sets' || years.length === groups.length).toBe(true);
  });
});

describe('finding cards', () => {
  test('results keep the same objects between searches', () => {
    const [i] = findCards(index, 'charizard 199/165');
    expect(cardAt(index, i)).toMatchObject({ id: 'sv03.5-199' });
    expect(cardAt(index, i)).toBe(cardAt(index, i));
  });
  test('a misspelling nothing matches gets a suggestion', () => {
    expect(findCards(index, 'bulbuhsuar')).toEqual([]);
    expect(suggestSpelling(index, 'bulbuhsuar')).toBe('bulbasaur');
    expect(suggestSpelling(index, 'qzxwvkjq')).toBe(null);
    expect(suggestSpelling(index, 'zz')).toBe(null);
  });
});

test('copies owned and rows of tiles', () => {
  expect([...ownedCounts([{ cardId: 'a', quantity: 2 }, { cardId: 'a', quantity: 1 }, { cardId: null, quantity: 1 }])]).toEqual([['a', 3]]);
  expect(inRows([1, 2, 3, 4], 3)).toEqual([[1, 2, 3], [4]]);
});

describe('what a set would cost to finish', () => {
  const variant = (price, source = 'tcgplayer', asOf = '2026-12-06T20:00:00Z') => ({ price, source, asOf });
  const cards = ['a', 'b', 'c', 'd'].map((id) => ({ id }));

  test('adds the cheapest TCGplayer price of each card and never another market’s', () => {
    const prices = new Map([
      ['a', [variant(0.1), variant(5)]],
      ['b', [variant(0.2, 'tcgplayer', '2026-12-05T20:00:00Z'), variant(0.05, 'cardmarket')]],
      ['c', [variant(9, 'cardmarket')]],
    ]);
    expect(costOf(cards, prices)).toEqual({ total: 0.3, priced: 2, unpriced: 1, waiting: 1, asOf: '2026-12-05T20:00:00Z' });
    expect(costOf(cards, new Map(cards.map(({ id }) => [id, null])))).toMatchObject({ total: 0, unpriced: 4, waiting: 0, asOf: null });
    expect(costOf([], prices)).toMatchObject({ total: 0, waiting: 0 });
  });

  test('the progress lines of a real set', () => {
    const set = setOf('sv03.5');
    const all = cardsInSet(index, 'sv03.5');
    expect(all.filter((card) => isNumbered(set, card.number))).toHaveLength(165);
    const prices = new Map(all.map(({ id }) => [id, [variant(1)]]));
    const items = [
      { cardId: 'sv03.5-001', setId: 'sv03.5', number: '001', variant: 'x', quantity: 1 },
      { cardId: 'sv03.5-199', setId: 'sv03.5', number: '199', variant: 'x', quantity: 2 },
    ];
    expect(progressLines(set, items, all, prices)).toMatchObject([
      { key: 'numbered', owned: 1, total: 165, cost: { total: 164 } },
      { key: 'all', owned: 2, total: 207, cost: { total: 205 } },
      { key: 'master', owned: 2, total: 360, cost: null },
    ]);
    // No secret cards and no usable count of printings: one line.
    expect(progressLines(setOf('base1'), [], cardsInSet(index, 'base1'), prices).map((l) => l.key)).toEqual(['numbered']);
    const jp = { id: 'jp-g1', total: null, totalAll: 36, counts: { normal: 0, holo: 0, reverse: 0, firstEd: 0 } };
    expect(progressLines(jp, [], [], prices)).toMatchObject([{ key: 'numbered', owned: 0, total: 36 }]);
  });
});
