import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, test } from 'vitest';
import { englishTraits, japaneseTraits } from '../scripts/traits.mjs';
import { buildIndex } from '../shared/search.js';
import { acrossLanguages, allCards, chosenFilters, filterCount, filterGroups, findInSet, narrow, NO_FILTERS, ONE_SET, rarityName, SET_SORTS, sortCards, toggleFilter } from '../src/sets/filters.js';
import { cardAt, findCards } from '../src/sets/find.js';

const load = (lang) => buildIndex(JSON.parse(readFileSync(new URL(`../public/data/catalogue-${lang}.json`, import.meta.url))));
let en;
let ja;
let set151;
beforeAll(() => {
  en = load('en');
  ja = load('ja');
  set151 = cardsOf('sv03.5');
});
const cardsOf = (id) => en.setCards[en.sets.findIndex((set) => set.id === id)];
const names = (positions, index = en) => positions.map((i) => index.cards[i][2]);
const numbers = (positions) => positions.map((i) => en.cards[i][1]);
const pick = (filters, positions = set151, about) => narrow(en, positions, { ...NO_FILTERS, ...filters }, about);
const group = (key, filters = {}, positions = set151, about) => filterGroups(en, positions, { ...NO_FILTERS, ...filters }, about).find((g) => g.key === key);
const counts = (g) => Object.fromEntries(g.options.map((o) => [o.key, o.count]));

describe('the traits in the card list', () => {
  test('there is one for every card', () => {
    for (const index of [en, ja]) {
      const { kind, type, stage, hp, finish } = index.traits;
      for (const list of [kind.of, type.of, stage.of, hp, finish.of]) expect(list).toHaveLength(index.cards.length);
    }
    expect(en.traits.artist.of).toHaveLength(en.cards.length);
  });

  test('hardly any are unknown', () => {
    const share = (list) => list.filter((v) => v >= 0).length / list.length;
    expect(share(en.traits.kind.of)).toBeGreaterThan(0.99);
    expect(share(en.traits.artist.of)).toBeGreaterThan(0.95);
    expect(share(ja.traits.kind.of)).toBeGreaterThan(0.9);
  });
});

describe('filtering a set', () => {
  test('by energy type, stage, kind and rarity', () => {
    expect(new Set(names(pick({ types: ['Fire'], stages: ['Stage 2'] })))).toEqual(new Set(['Charizard ex']));
    expect(numbers(pick({ types: ['Fire'], stages: ['Stage 2'], rarities: ['Special Illustration Rare'] }))).toEqual(['199']);
    expect(names(pick({ kinds: ['Supporter'] }))).toContain("Erika's Invitation");
    expect(names(pick({ kinds: ['Basic Energy'] })).every((n) => / Energy$/.test(n))).toBe(true);
  });

  test('several options in a group show the cards of any of them', () => {
    const [fire, water] = [pick({ types: ['Fire'] }), pick({ types: ['Water'] })];
    expect(pick({ types: ['Fire', 'Water'] })).toHaveLength(fire.length + water.length);
  });

  test('by HP, artist, finish and whether it’s a secret rare', () => {
    expect(new Set(names(pick({ hp: ['230 and up'] })))).toContain('Charizard ex');
    expect(names(pick({ artists: ['PLANETA Mochizuki'] }))).toContain('Charizard ex');
    expect(numbers(pick({ finishes: ['Reverse holo'] }))).toContain('001');
    expect(numbers(pick({ numbers: ['Secret rares'] }))[0]).toBe('166');
  });

  test('by whether you have it, and by price', () => {
    const about = { owned: new Set([set151[0]]), price: (i) => ({ [set151[0]]: 0.5, [set151[1]]: 1, [set151[2]]: null })[i] };
    expect(pick({ owned: ['Owned'] }, set151, about)).toEqual([set151[0]]);
    expect(pick({ owned: ['Not owned'] }, set151, about)).toHaveLength(set151.length - 1);
    expect(pick({ prices: ['Under $1'] }, set151, about)).toEqual([set151[0]]);
    expect(pick({ prices: ['$1 to $5', 'No price'] }, set151, about)).toEqual([set151[1], set151[2]]);
  });

  test('by special kinds of Pokémon', () => {
    expect(names(pick({ specials: ['ex'] })).every((n) => n.endsWith(' ex'))).toBe(true);
    const all = allCards(en);
    expect(names(pick({ specials: ['Gold Star'] }, all)).some((n) => n.includes('Charizard'))).toBe(true);
    expect(names(pick({ specials: ['V'] }, all))).not.toContain('Unown V');
    expect(names(pick({ specials: ['Mega'] }, all))).not.toContain('Mega Turbo');
    expect(names(pick({ specials: ['Trainer’s Pokémon'] }, all))).not.toContain("Boss's Orders");
  });

  test('nothing chosen leaves the list as it is', () => {
    expect(pick({})).toBe(set151);
  });
});

describe('what’s offered', () => {
  test('only what the cards have, in a sensible order, with how many', () => {
    expect(group('rarities').options.map((o) => o.key)).toEqual(['Common', 'Uncommon', 'Rare', 'Double Rare', 'Ultra Rare', 'Illustration Rare', 'Special Illustration Rare', 'Hyper Rare']);
    expect(group('types').options[0]).toMatchObject({ key: 'Grass', label: 'Grass', color: expect.any(String) });
    expect(group('sets')).toBeUndefined(); // there's only one
    expect(group('specials').options.map((o) => o.key)).toEqual(['ex']); // only one, but not every card is
    for (const { key, count } of group('types').options) expect(pick({ types: [key] })).toHaveLength(count);
  });

  test('a count takes the other groups into account, but not its own', () => {
    const before = counts(group('types'));
    expect(counts(group('types', { types: ['Fire'] }))).toEqual(before);
    const after = counts(group('types', { rarities: ['Double Rare'] }));
    expect(after.Fire).toBe(pick({ rarities: ['Double Rare'], types: ['Fire'] }).length);
    expect(Object.keys(after)).toEqual(Object.keys(before)); // nothing jumps around
  });

  test('a price that isn’t known yet counts as one that may pass', () => {
    const price = (i) => (i === set151[0] ? 0.5 : undefined);
    expect(counts(group('types', { prices: ['Under $1'] }, set151, { price }))).toEqual(counts(group('types')));
    expect(counts(group('prices', { prices: ['Under $1'] }, set151, { price }))).toMatchObject({ 'Under $1': 1, '$1 to $5': 0 });
    expect(group('prices', {}, set151, { price: () => undefined }).options.map((o) => o.count)).toEqual(Array(6).fill(null));
  });

  test('what’s chosen stays offered, even if no card has it', () => {
    expect(counts(group('rarities', { rarities: ['LEGEND'] }))).toMatchObject({ LEGEND: 0 });
  });

  test('sets and series come newest first, artists by how many cards they drew', () => {
    const all = allCards(en);
    expect(group('series', {}, all).options[0].key).toBe('Mega Evolution');
    expect(group('sets', {}, all).options.slice(-4).map((o) => o.label)).toContain('Base Set');
    const { options } = group('artists', {}, all);
    expect(options[0].count).toBeGreaterThan(options[1].count);
  });

  test('groups can be left out', () => {
    const keys = filterGroups(en, findCards(en, 'pikachu'), NO_FILTERS, {}, ONE_SET).map((g) => g.key);
    for (const key of ONE_SET) expect(keys).not.toContain(key);
    expect(keys).toContain('rarities');
  });

  test('works for Japanese cards', () => {
    const keys = filterGroups(ja, findCards(ja, 'charizard'), NO_FILTERS).map((g) => g.key);
    expect(keys).toEqual(expect.arrayContaining(['rarities', 'types', 'specials', 'years', 'sets']));
    expect(keys).not.toContain('series');
    expect(names(narrow(ja, findCards(ja, 'charizard'), { ...NO_FILTERS, types: ['Water'] }), ja)).not.toContain('Charizard ex');
  });

  test('a card list from before there were traits still works', () => {
    const old = { ...en, traits: null };
    expect(filterGroups(old, set151, NO_FILTERS).map((g) => g.key)).toEqual(expect.arrayContaining(['rarities', 'specials', 'numbers']));
    expect(findInSet(old, set151, 'charizard').length).toBeGreaterThan(1);
  });
});

test('turning filters on and off', () => {
  const on = toggleFilter(toggleFilter(NO_FILTERS, 'types', 'Fire'), 'sets', 'sv03.5');
  expect(filterCount(on)).toBe(2);
  expect(chosenFilters(en, on).map((f) => f.label)).toEqual(['Fire', '151']);
  expect(toggleFilter(toggleFilter(on, 'types', 'Fire'), 'sets', 'sv03.5')).toEqual(NO_FILTERS);
  expect(acrossLanguages(on)).toEqual({ ...NO_FILTERS, types: ['Fire'] });
});

test('one name for each rarity', () => {
  expect(rarityName('Special illustration rare')).toBe('Special Illustration Rare');
  expect(rarityName('Rare Holo')).toBe(rarityName('Holo Rare'));
  expect(rarityName('ACE SPEC Rare')).toBe('ACE SPEC Rare');
});

describe('finding a card in a set', () => {
  const find = (text) => findInSet(en, set151, text);
  test('by name, number, rarity or artist', () => {
    expect(new Set(names(find('chariz')))).toEqual(new Set(['Charizard ex']));
    expect(numbers(find('199/165'))).toEqual(['199']);
    expect(numbers(find('#6'))).toEqual(['006']);
    expect(numbers(find('6')).slice(0, 2)).toEqual(['006', '060']);
    expect(numbers(find('charizard special'))).toEqual(['199']);
    expect(names(find('planeta mochizuki'))).toContain('Charizard ex');
    expect(find('')).toBe(set151);
    expect(find('umbreon')).toEqual([]);
  });
  test('misspelt', () => {
    expect(new Set(names(find('charzard')))).toEqual(new Set(['Charizard ex']));
  });
});

describe('sorting', () => {
  test('by price, with unpriced cards last', () => {
    const price = (i) => [2, 5, null, 1][i - set151[0]];
    const four = set151.slice(0, 4);
    const at = (key) => sortCards(en, four, key, { price }).map((i) => four.indexOf(i));
    expect(at('dearest')).toEqual([1, 0, 3, 2]);
    expect(at('cheapest')).toEqual([3, 0, 1, 2]);
    expect(at('found')).toEqual([0, 1, 2, 3]);
  });
  test('by rarity and name', () => {
    const rarest = sortCards(en, set151, 'rarity');
    expect(cardAt(en, rarest[0]).rarity).toBe('Hyper rare');
    expect(cardAt(en, rarest.at(-1)).rarity).toBe('Common');
    expect(names(sortCards(en, set151, 'name'))[0]).toBe('Abra');
  });
  test('every card, newest set first', () => {
    const all = allCards(en);
    expect(all).toHaveLength(en.cards.length);
    const date = (i) => en.sets[en.cards[i][0]].released;
    expect(date(all[0]) >= date(all[5000])).toBe(true);
    expect(date(sortCards(en, all, 'oldest')[0]) <= '1999-01-09').toBe(true);
  });
  test('sorting doesn’t disturb the list it was given', () => {
    const before = [...set151];
    for (const { key } of SET_SORTS) sortCards(en, set151, key, { price: () => 1 });
    expect(set151).toEqual(before);
  });
});

describe('building the traits', () => {
  const card = (name, traits, more) => ({ name, traits, finishes: new Set(['normal']), printings: [], ...more });
  const english = [
    card('Pikachu', { category: 'Pokemon', types: ['Lightning'], hp: 60, stage: 'Basic', illustrator: 'Ken Sugimori' }, { finishes: new Set(['normal', 'reverse']), printings: [{ name: 'Master Ball' }, { name: '', firstEdition: true }] }),
    card('Raichu', { category: 'Pokemon', types: ['Lightning'], hp: 120, stage: 'Stage1', illustrator: 'KEN SUGIMORI' }),
    card('Pokémon Catcher', { category: 'Trainer', trainerType: 'Item', illustrator: 'Ken Sugimori' }),
    card('Fire Energy', { category: 'Energy', energyType: 'Normal' }),
    card('Double Turbo Energy', { category: 'Energy' }),
    card('New Card', undefined),
  ];
  const at = ({ names: list, of }, i) => list[of[i]];

  test('from what TCGdex says', () => {
    const t = englishTraits(english);
    expect(english.map((_, i) => at(t.kind, i))).toEqual(['Pokémon', 'Pokémon', 'Item', 'Basic Energy', 'Special Energy', undefined]);
    expect(at(t.stage, 1)).toBe('Stage 1');
    expect(t.hp).toEqual([60, 120, 0, 0, 0, 0]);
    expect(t.artist.names).toEqual(['Ken Sugimori']);
    expect(t.finish.names.filter((_, p) => t.finish.of[0] & (2 ** p))).toEqual(['Not foil', 'Reverse holo', '1st Edition', 'Master Ball']);
  });

  test('for Japanese cards, from TCGplayer and the English cards of the same name', () => {
    const t = japaneseTraits(
      [
        { name: 'Pikachu (Master Ball Pattern)', plain: 'Pikachu', hp: 70, released: '2024-01-01' },
        { name: 'Pokemon Catcher', plain: 'Pokémon Catcher' },
        { name: 'Nobody', plain: 'Nobody' },
        { name: 'Slowpoke', plain: 'Slowpoke', hp: 50, released: '1999-06-01' },
        { name: "Jasmine's Raichu", plain: "Jasmine's Raichu", hp: 90 },
      ],
      [
        ...english,
        { ...card('Slowpoke', { category: 'Pokemon', types: ['Water'], hp: 50 }), released: '2020-01-01' },
        { ...card('Slowpoke', { category: 'Pokemon', types: ['Psychic'], hp: 50 }), released: '1999-10-10' },
      ],
    );
    expect([0, 1, 2, 3, 4].map((i) => at(t.kind, i))).toEqual(['Pokémon', 'Item', undefined, 'Pokémon', 'Pokémon']);
    const types = (i) => t.type.names.filter((_, p) => t.type.of[i] & (2 ** p));
    expect([0, 3, 4].map(types)).toEqual([['Lightning'], ['Psychic'], ['Lightning']]);
    expect(t.hp[0]).toBe(70);
    expect(t.finish.names.filter((_, p) => t.finish.of[0] & (2 ** p))).toEqual(['Master Ball']);
  });
});
