import { expect, test } from 'vitest';
import { arrange, changeOf, filterCount, filterOptions, NO_FILTERS } from '../src/portfolio/arrange';

const card = (id, more) => ({ id, name: id, setName: 'Base Set', number: '1', quantity: 1, price: 1, previousPrice: null, condition: 'NM', grade: null, finish: 'holofoil', lang: 'en', addedAt: 0, ...more });
const items = [
  card('Pikachu', { number: '58', price: 4, quantity: 5, finish: 'normal', addedAt: 3 }),
  card('Charizard', { number: '4', price: 100, grade: { company: 'PSA', value: '8' }, previousPrice: 160, addedAt: 1 }),
  card('Iono’s Bellibolt ex', { setName: 'Paldea Evolved', number: 'TG05', price: null, needsCheck: true, condition: 'LP', addedAt: 2 }),
  card('Flabébé', { setName: '', number: '', price: 2, lang: 'ja', previousPrice: 1, quantity: 2 }),
];
const names = (options) => arrange(items, options).map((i) => i.id);

test('search starts at the start of a word and ignores accents and apostrophes', () => {
  expect(names({ query: 'pika' })).toEqual(['Pikachu']);
  expect(names({ query: 'chu' })).toEqual([]);
  expect(names({ query: 'flabebe' })).toEqual(['Flabébé']);
  expect(names({ query: 'ionos belli' })).toEqual(['Iono’s Bellibolt ex']);
  expect(names({ query: 'base psa' })).toEqual(['Charizard']);
  expect(names({ query: '   ' })).toHaveLength(4);
});

test('search finds a card number however it is written', () => {
  for (const query of ['4', '#4', '004', '4/102', 'charizard 4/102']) expect(names({ query })).toEqual(['Charizard']);
  expect(names({ query: 'tg5' })).toEqual(['Iono’s Bellibolt ex']);
});

test('sorts', () => {
  expect(names({ sort: 'value' })).toEqual(['Charizard', 'Pikachu', 'Flabébé', 'Iono’s Bellibolt ex']);
  expect(names({ sort: 'newest' })[0]).toBe('Pikachu');
  expect(names({ sort: 'name' })).toEqual(['Charizard', 'Flabébé', 'Iono’s Bellibolt ex', 'Pikachu']);
  expect(names({ sort: 'set' })).toEqual(['Charizard', 'Pikachu', 'Iono’s Bellibolt ex', 'Flabébé']);
  expect(names({ sort: 'number' })).toEqual(['Charizard', 'Pikachu', 'Iono’s Bellibolt ex', 'Flabébé']);
  expect(names({ sort: 'change' }).slice(0, 2)).toEqual(['Charizard', 'Flabébé']);
  expect(names({ sort: 'no such sort' })).toEqual(names({ sort: 'value' }));
});

test('sorting doesn’t touch the list it was given', () => {
  const before = [...items];
  arrange(items, { sort: 'name' });
  expect(items).toEqual(before);
});

test('a change counts every copy and needs both prices', () => {
  expect(items.map(changeOf)).toEqual([0, -60, 0, 2]);
});

test('filters: any of the choices in a group, all of the groups', () => {
  const only = (filters) => names({ filters: { ...NO_FILTERS, ...filters } });
  expect(only({ sets: ['Base Set'] })).toEqual(['Charizard', 'Pikachu']);
  expect(only({ sets: ['Base Set', ''] })).toHaveLength(3);
  expect(only({ sets: ['Base Set'], finishes: ['normal'] })).toEqual(['Pikachu']);
  expect(only({ conditions: ['graded'] })).toEqual(['Charizard']);
  expect(only({ conditions: ['NM'] })).toEqual(['Pikachu', 'Flabébé']);
  expect(only({ languages: ['ja'] })).toEqual(['Flabébé']);
  expect(only({ checks: ['check'] })).toEqual(['Iono’s Bellibolt ex']);
  expect(only({ checks: ['unpriced'] })).toEqual(['Iono’s Bellibolt ex']);
  expect(only({ checks: ['duplicates'] })).toEqual(['Pikachu', 'Flabébé']);
  expect(only({ checks: ['duplicates', 'check'] })).toEqual([]);
  expect(filterCount({ ...NO_FILTERS, sets: ['a', 'b'], checks: ['check'] })).toBe(3);
});

test('only offers filters that would find something', () => {
  const options = filterOptions(items);
  expect(options.sets[0]).toEqual({ key: 'Base Set', label: 'Base Set', count: 2 });
  expect(options.sets.find((o) => o.key === '').label).toBe('No set');
  expect(options.finishes.map((o) => o.key)).toEqual(['normal', 'holofoil']);
  expect(options.conditions.map((o) => [o.key, o.count])).toEqual([['NM', 2], ['LP', 1], ['graded', 1]]);
  expect(filterOptions([]).checks).toEqual([]);
});
