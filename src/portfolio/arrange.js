// Finding your way around a collection: searching, sorting and filtering it.
import { fold, normNumber } from '../../shared/search.js';
import { itemValue } from '../collection';
import { CONDITIONS } from '../value/condition';

const FINISHES = [
  ['normal', 'Not foil'],
  ['holofoil', 'Holo'],
  ['reverse-holofoil', 'Reverse holo'],
];
const LANGUAGES = [
  ['en', 'English'],
  ['ja', 'Japanese'],
  ['other', 'Other'],
];
const CHECKS = [
  ['check', 'Needs a look', (i) => i.needsCheck],
  ['unpriced', 'No price', (i) => i.price == null],
  ['duplicates', 'More than one copy', (i) => i.quantity > 1],
];

export const NO_FILTERS = { sets: [], finishes: [], conditions: [], languages: [], checks: [] };

/** What the price of all copies did at the last update; 0 when that isn't known. */
export const changeOf = (item) => (item.price != null && item.previousPrice != null ? (item.price - item.previousPrice) * (item.quantity || 1) : 0);

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const bySet = (a, b) => collator.compare(a.setName || '￿', b.setName || '￿');
const byNumber = (a, b) => collator.compare(normNumber(a.number) || '￿', normNumber(b.number) || '￿');
const byName = (a, b) => collator.compare(a.name, b.name);
const byWorth = (a, b) => itemValue(b) - itemValue(a);

export const SORTS = [
  { key: 'value', label: 'Value', said: 'by value', compare: byWorth },
  { key: 'newest', label: 'Newest', said: 'newest first', compare: (a, b) => (b.addedAt || 0) - (a.addedAt || 0) },
  { key: 'name', label: 'Name', said: 'by name', compare: (a, b) => byName(a, b) || byWorth(a, b) },
  { key: 'set', label: 'Set', said: 'by set', compare: (a, b) => bySet(a, b) || byNumber(a, b) },
  { key: 'number', label: 'Number', said: 'by number', compare: (a, b) => byNumber(a, b) || bySet(a, b) },
  { key: 'change', label: 'Biggest change', said: 'by biggest change', compare: (a, b) => Math.abs(changeOf(b)) - Math.abs(changeOf(a)) || byWorth(a, b) },
];
export const sortOf = (key) => SORTS.find((s) => s.key === key) || SORTS[0];

const conditionKey = (i) => (i.grade ? 'graded' : i.condition || 'NM');
const setKey = (i) => i.setName || '';

function tally(items, keyOf) {
  const counts = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (key != null) counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

const present = (pairs, counts) => pairs.filter(([key]) => counts.has(key)).map(([key, label]) => ({ key, label, count: counts.get(key) }));

/** The filters worth offering: only what is in the collection, with how many cards each has. */
export function filterOptions(items) {
  const sets = [...tally(items, setKey)].map(([key, count]) => ({ key, label: key || 'No set', count })).sort((a, b) => b.count - a.count || collator.compare(a.label, b.label));
  return {
    sets,
    finishes: present(FINISHES, tally(items, (i) => i.finish)),
    conditions: present([...CONDITIONS.map((c) => [c.key, c.label]), ['graded', 'Graded']], tally(items, conditionKey)),
    languages: present(LANGUAGES, tally(items, (i) => i.lang || 'en')),
    checks: CHECKS.map(([key, label, test]) => ({ key, label, count: items.filter(test).length })).filter((o) => o.count),
  };
}

export const filterCount = (filters) => Object.values(filters).reduce((sum, list) => sum + list.length, 0);

/** The text a search looks through, worked out once per item. */
const texts = new WeakMap();
function textOf(item) {
  let text = texts.get(item);
  if (text == null) {
    const grade = item.grade ? `${item.grade.company} ${item.grade.value}` : '';
    text = ` ${fold([item.name, item.setName, item.variantLabel, item.rarity, grade, item.note].filter(Boolean).join(' '))} ${normNumber(item.number)} `;
    texts.set(item, text);
  }
  return text;
}

/** The words of a search: "25/102" looks for the number 25, "#025" too. */
export const searchWords = (query) =>
  query
    .trim()
    .split(/\s+/)
    .flatMap((raw) => {
      const number = /^#?([a-z]{0,5}\d+[a-z]?)(\/\S*)?$/i.exec(raw);
      if (number) return [normNumber(number[1])];
      return fold(raw).split(' ');
    })
    .filter(Boolean);

/** Every word has to start a word of the card. */
function matcher(query) {
  const words = searchWords(query);
  return (item) => words.every((w) => textOf(item).includes(` ${w}`));
}

export function arrange(items, { query = '', sort = 'value', filters = NO_FILTERS } = {}) {
  const matches = query.trim() ? matcher(query) : null;
  const tests = CHECKS.filter(([key]) => filters.checks.includes(key)).map(([, , test]) => test);
  const within = (list, key) => !list.length || list.includes(key);
  const kept = items.filter(
    (i) =>
      (!matches || matches(i)) &&
      within(filters.sets, setKey(i)) &&
      within(filters.finishes, i.finish) &&
      within(filters.conditions, conditionKey(i)) &&
      within(filters.languages, i.lang || 'en') &&
      tests.every((test) => test(i)),
  );
  return kept.sort(sortOf(sort).compare);
}
