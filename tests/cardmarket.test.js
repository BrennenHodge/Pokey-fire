import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { checkCardmarket, sameName } from '../scripts/cardmarket.mjs';

const NAMES = ['Pikachu', 'Raichu', 'Espeon', 'Umbreon', 'Gligar', 'Larvitar', 'Houndour', 'Natu', 'Espeon', 'Rayquaza ☆'];
// Expansion 1 has the set in card order from id 101; expansion 2 has an unrelated Rayquaza.
const products = [
  ...NAMES.map((name, i) => ({ idProduct: 101 + i, idExpansion: 1, name: `${name.replace(' ☆', ' Gold Star')} [Attack | Other]` })),
  { idProduct: 7, idExpansion: 2, name: 'Rayquaza [Dragon Aura]' },
];
const set = (ids) => NAMES.map((name, i) => ({ id: `s-${i + 1}`, name, number: String(i + 1), list: [{ product: i + 1, cardmarket: ids[i] ?? null, name: '', main: true }] }));
const right = NAMES.map((_, i) => 101 + i);
const idsIn = (cards) => cards.map((c) => c.list[0].cardmarket);

it.each([
  ['Pikachu', 'Pikachu Lv.12 [Thunder Shock]', true],
  ['Pikachu ☆', 'Pikachu Gold Star', true],
  ['Nidoran ♂', 'Nidoran [M] [Horn]', true],
  ['Coating Metal Energy', 'Coating [M] Energy', true],
  ['Raichu δ', 'Raichu Delta Species', true],
  ['Mewtwo', 'Mew [Psywave]', false],
  ['Pikachu ☆', 'Pikachu [Thunder Wave]', false],
  ['Lapras', 'Lapras VMAX', false],
])('%s and %s', (ours, theirs, same) => expect(sameName(ours, theirs)).toBe(same));

it('leaves right links alone', () => {
  const cards = set(right);
  checkCardmarket([cards], products);
  expect(idsIn(cards)).toEqual(right);
});

it('puts right a link to another card, one two cards share, and one that is missing', () => {
  const cards = set([101, undefined, 103, 104, 105, 106, 107, 108, 103, 7]);
  checkCardmarket([cards], products);
  expect(idsIn(cards)).toEqual(right);
});

it('drops what it can’t be sure of', () => {
  const few = set([undefined, 102, 103, 103, undefined, undefined, undefined, undefined, 103]).filter((_, i) => [1, 2, 3, 8].includes(i));
  checkCardmarket([few], products);
  expect(idsIn(few)).toEqual([102, null, null, null]);
});

it('no product in the built catalogue belongs to two cards', () => {
  const { cards } = JSON.parse(readFileSync(new URL('../public/data/printings-en.json', import.meta.url)));
  for (const column of [0, 2]) {
    const owner = new Map();
    for (const [id, list] of Object.entries(cards)) {
      for (const product of new Set(list.map((row) => row[column]).filter(Boolean))) {
        expect(owner.get(product), `${product}: ${id}`).toBeUndefined();
        owner.set(product, id);
      }
    }
  }
  expect(cards['ex13-104'][0][2]).toBe(277074); // Pikachu ☆
  expect(cards['ex4-1'][0][2]).toBe(275978); // a set TCGdex links to the wrong expansion
});
