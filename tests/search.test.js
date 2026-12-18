import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { briefOf, buildIndex, buildIndexInSlices, cardsInSet, distance, fold, isJapanese, normNumber, parseQuery, search } from '../shared/search.js';
import { CASES } from './search.cases.js';

const load = (lang) => buildIndex(JSON.parse(readFileSync(new URL(`../public/data/catalogue-${lang}.json`, import.meta.url))));
const index = { en: load('en'), ja: load('ja') };
const find = (query, options) => search(index.en, query, options).results;

describe('real searches on the real catalogue', () => {
  it('finds the card in the first five results at least 95% of the time', () => {
    const missed = CASES.filter(({ query, lang, isRight }) => !search(index[lang], query, { lang, limit: 5 }).results.some(isRight));
    const share = 1 - missed.length / CASES.length;
    console.log(`${CASES.length} searches, ${(share * 100).toFixed(1)}% right${missed.length ? `; missed: ${missed.map((c) => c.query).join(', ')}` : ''}`);
    expect(share).toBeGreaterThanOrEqual(0.95);
  });

  it('takes well under 15 ms each', () => {
    const started = performance.now();
    for (const { query, lang } of CASES) search(index[lang], query, { lang });
    expect((performance.now() - started) / CASES.length).toBeLessThan(15);
  });
});

describe('ranking', () => {
  it('puts the exact name before longer ones', () => {
    expect(find('lugia')[0].name).toBe('Lugia');
    expect(find('pikachu v')[0].name).toBe('Pikachu V');
  });

  it('puts the set whose printed total matches first', () => {
    expect(find('charizard 4/102')[0].id).toBe('base1-4');
    expect(find('charizard 4/130')[0].id).toBe('base4-4');
  });

  it('finds reprints by their printed number, after the original', () => {
    expect(find('charizard 4/102').slice(0, 3).map((c) => c.id)).toEqual(['base1-4', '30th-c-001', 'cel25cc-CC002']);
  });

  it('takes a ball for the pattern when a Pokémon is named', () => {
    expect(find('pikachu master ball')[0].name).toBe('Pikachu');
    expect(find('master ball')[0].name).toBe('Master Ball');
  });

  it('still finds the name when the number is wrong', () => {
    expect(find('umbreon vmax 999')[0].name).toBe('Umbreon VMAX');
  });

  it('puts secret rares first on a tie', () => {
    expect(find('umbreon vmax alt')[0].id).toBe('swsh7-215');
  });
});

describe('language', () => {
  it('never crosses into another language', () => {
    expect(search(index.en, 'charizard', { lang: 'ja' }).total).toBe(0);
    expect(search(index.en, 'リザードン').total).toBe(0);
    expect(search(index.ja, 'charizard', { lang: 'ja', limit: 50 }).results.every((c) => c.lang === 'ja' && c.id.startsWith('jp-'))).toBe(true);
  });

  it('recognises a Japanese query', () => {
    expect(isJapanese('リザードンex')).toBe(true);
    expect(isJapanese('charizard é')).toBe(false);
  });
});

describe('pages', () => {
  it('splits results without overlap', () => {
    const one = find('pikachu', { limit: 10 });
    const two = find('pikachu', { limit: 10, offset: 10 });
    const total = search(index.en, 'pikachu').total;
    expect(total).toBeGreaterThan(100);
    expect(new Set([...one, ...two].map((c) => c.id)).size).toBe(20);
  });

  it('copes with nothing, nonsense and very long input', () => {
    for (const q of ['', ' ', '///', '#', 'zzzzqqqq', 'a'.repeat(5000), '!'.repeat(500), null, undefined]) expect(() => search(index.en, q)).not.toThrow();
    expect(search(index.en, 'zzzzqqqq')).toEqual({ results: [], total: 0 });
  });
});

describe('catalogue', () => {
  it('has the cards, without duplicates or TCG Pocket', () => {
    expect(index.en.cards.length).toBeGreaterThan(21000);
    expect(index.en.ids.size).toBe(index.en.cards.length);
    expect(index.ja.ids.size).toBe(index.ja.cards.length);
    expect(index.en.sets.some((s) => ['A1', 'B1', 'P-A'].includes(s.id))).toBe(false);
  });

  it('builds a brief with a picture address', () => {
    expect(briefOf(index.en, 'sv03.5-199')).toEqual({
      id: 'sv03.5-199', lang: 'en', name: 'Charizard ex', number: '199', setId: 'sv03.5', setName: '151', setTotal: 165,
      image: 'https://assets.tcgdex.net/en/sv/sv03.5/199/low.webp', rarity: 'Special illustration rare',
    });
    expect(briefOf(index.en, 'nope-1')).toBeNull();
  });

  it('lists a set in order', () => {
    const cards = cardsInSet(index.en, 'sv03.5');
    expect(cards).toHaveLength(207);
    expect(cards[0].name).toBe('Bulbasaur');
    expect(cardsInSet(index.en, 'nope')).toEqual([]);
  });
});

describe('reading a query', () => {
  it.each([
    ['Charizard 199/165', { words: ['charizard'], number: '199', total: 165 }],
    ['Pikachu #025', { words: ['pikachu'], number: '25', total: null }],
    ['GG56/GG70', { words: [], number: 'gg56', total: 70 }],
    ['Boss’s Orders', { words: ['bosss', 'orders'], number: null, total: null }],
    ['Flabébé', { words: ['flabebe'], number: null, total: null }],
  ])('%s', (query, want) => expect(parseQuery(query)).toEqual(want));

  it('folds text and numbers for comparing', () => {
    expect(fold('Farfetch’d')).toBe(fold("farfetch'd"));
    expect(fold('Charizard ☆ δ')).toBe('charizard star delta');
    expect(['025', 'SWSH020', 'TG05', '4a'].map(normNumber)).toEqual(['25', 'swsh20', 'tg5', '4a']);
  });

  it('measures typos', () => {
    expect(distance('charzard', 'charizard', 2)).toBe(1);
    expect(distance('mewtow', 'mewtwo', 2)).toBe(1);
    expect(distance('abc', 'xyz', 2)).toBe(3);
  });
});

it('builds the same index in slices', async () => {
  const catalogue = JSON.parse(readFileSync(new URL('../public/data/catalogue-en.json', import.meta.url)));
  const sliced = await buildIndexInSlices(catalogue, 0);
  const whole = buildIndex(catalogue);
  expect(sliced.ids).toEqual(whole.ids);
  expect(sliced.sortedNames).toEqual(whole.sortedNames);
  expect(search(sliced, 'charizard')).toEqual(search(whole, 'charizard'));
});
