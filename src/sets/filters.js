// Narrowing cards down: what they can be filtered and sorted by. Cards are positions in the search index
// (shared/search.js), so this works on a set, on search results or on every card there is.
import { distance, fold, normNumber } from '../../shared/search.js';
import { searchWords } from '../portfolio/arrange';
import { isNumbered } from '../value/sets';

const NONE = [];
const memo = (make) => {
  const made = new Map();
  return (key) => {
    if (!made.has(key)) made.set(key, make(key));
    return made.get(key);
  };
};

// ---- Names ----

/** The colours of the energy types. */
const TYPE_COLORS = {
  Grass: '#4a9c3f',
  Fire: '#e8552d',
  Water: '#2f8fd6',
  Lightning: '#eab308',
  Psychic: '#9b59b6',
  Fighting: '#b5632f',
  Darkness: '#4b5768',
  Metal: '#8d99a6',
  Fairy: '#e06aa5',
  Dragon: '#a8842c',
  Colorless: '#cfc8b8',
};

// The card databases don't agree on names, or on capitals.
const RARITY_NAMES = { 'rare holo': 'Holo Rare', 'rare prime': 'Prime', 'rare holo lv.x': 'LV.X', 'rare holo legend': 'LEGEND', kagayaku: 'Radiant Rare' };
export const rarityName = memo((name) => RARITY_NAMES[name.toLowerCase()] ?? name.replace(/(^| )[a-z]/g, (ch) => ch.toUpperCase()));

// Most common first.
const RARITIES = [
  'Common', 'Uncommon', 'Rare', 'Common Holo', 'Holo Rare', 'Promo', 'Ultra-Rare Common', 'Ultra-Rare Uncommon', 'Holo Rare V', 'Holo Rare VMAX', 'Holo Rare VSTAR',
  'Prime', 'LV.X', 'LEGEND', 'Amazing Rare', 'Radiant Rare', 'Prism Rare', 'Double Rare', 'Triple Rare', 'ACE Rare', 'ACE SPEC Rare', 'Trainer Rare', 'Full Art Trainer', 'Ultra Rare',
  'Super Rare Holo', 'Super Rare', 'Character Rare', 'Character Super Rare', 'Illustration Rare', 'Art Rare', 'Special Illustration Rare', 'Special Art Rare', 'Shining', 'Shiny Rare',
  'Shiny Rare V', 'Shiny Rare VMAX', 'Shiny Ultra Rare', 'Shiny Secret Rare', 'Classic Collection', 'Pikachu Rare', 'Mega Attack Rare', 'Mega Ultra Rare', 'Secret Rare', 'Hyper Rare',
  'Mega Hyper Rare', 'Black White Rare', 'Futuristic Rare', 'RGB Rare',
];
const rarityRank = new Map(RARITIES.map((name, at) => [name, at]));

// Told by the card's name.
const SPECIALS = [
  ['ex', / ex$/],
  ['EX', /[ -]EX$/],
  ['GX', /[ -]GX$/],
  ['V', /^(?!Unown).* V$/],
  ['VMAX', / VMAX$/],
  ['VSTAR', / VSTAR$/],
  ['V-UNION', / V-UNION$/i],
  ['Mega', /^(M|Mega) .*(EX|ex|GX)$/],
  ['Tag Team', / & .*GX$/],
  ['BREAK', / BREAK$/],
  ['Prime', / Prime$/],
  ['LV.X', / LV\.X$/i],
  ['LEGEND', / LEGEND$/i],
  ['Gold Star', /[★☆]| Star$/],
  ['Prism Star', /[◇♢]|Prism Star/],
  ['Radiant', /^Radiant /],
  ['Shining', /^Shining /],
  ['Delta Species', /δ|Delta Species/],
  ['Regional form', /^(Alolan|Galarian|Hisuian|Paldean) /],
  ['Trainer’s Pokémon', /^.*['’]s /],
  ['Dark Pokémon', /^Dark /],
];
const specialsOf = (name) => SPECIALS.filter(([, test]) => test.test(name)).map(([key]) => key);

const HP = [
  ['Up to 60', 60],
  ['70 to 100', 100],
  ['110 to 150', 150],
  ['160 to 220', 220],
  ['230 and up', Infinity],
];
const PRICES = [
  ['Under $1', 1],
  ['$1 to $5', 5],
  ['$5 to $20', 20],
  ['$20 to $50', 50],
  ['$50 to $100', 100],
  ['$100 and up', Infinity],
];
const NO_PRICE = 'No price';

// ---- Reading a card ----

// One of a kind: [name], or none when it isn't known.
function one(column) {
  if (!column) return null;
  const lists = column.names.map((name) => [name]);
  return (i) => lists[column.of[i]] ?? NONE;
}
// Several at once (see `traits` in shared/search.js).
function several(column) {
  if (!column) return null;
  const listOf = memo((sum) => column.names.filter((_, at) => Math.floor(sum / 2 ** at) % 2));
  return (i) => listOf(column.of[i]);
}
const lists = memo((value) => [value]);
const setOf = (index, i) => index.sets[index.cards[i][0]];

const kindOf = (index) => one(index.traits?.kind);

// `read` gives what a card has of each: a function of the index, then of (position, { owned, price }).
// `order` lists its options; without one, the most cards come first. `newest` puts the newest set first.
const FACETS = [
  { key: 'owned', title: 'Your collection', order: ['Owned', 'Not owned'], read: () => (i, { owned }) => (owned ? lists(owned.has(i) ? 'Owned' : 'Not owned') : NONE) },
  {
    key: 'prices',
    title: 'Price',
    order: [...PRICES.map(([name]) => name), NO_PRICE],
    read: () => (i, { price }) => {
      const value = price?.(i);
      if (value === undefined) return NONE;
      return lists(value === null ? NO_PRICE : PRICES.find(([, under]) => value < under)[0]);
    },
  },
  { key: 'rarities', title: 'Rarity', order: RARITIES, read: (index) => (i) => (index.cards[i][3] >= 0 ? lists(rarityName(index.rarities[index.cards[i][3]])) : NONE) },
  { key: 'types', title: 'Energy type', order: Object.keys(TYPE_COLORS), read: (index) => several(index.traits?.type) },
  { key: 'kinds', title: 'Kind of card', order: ['Pokémon', 'Supporter', 'Item', 'Stadium', 'Tool', 'Other Trainer', 'Basic Energy', 'Special Energy'], read: kindOf },
  {
    key: 'specials',
    title: 'Special Pokémon',
    order: SPECIALS.map(([key]) => key),
    read(index) {
      const kind = kindOf(index);
      // Japanese names can end with the printing: "Charizard ex (Master Ball Pattern)".
      const specials = memo((name) => specialsOf(name.replace(/\s*[([].*$/, '')));
      return (i) => {
        const [known] = kind?.(i) ?? NONE;
        return known && known !== 'Pokémon' ? NONE : specials(index.cards[i][2]);
      };
    },
  },
  { key: 'finishes', title: 'Finish', order: ['Not foil', 'Holo', 'Reverse holo', 'Poké Ball', 'Master Ball', '1st Edition', 'Stamped'], read: (index) => several(index.traits?.finish) },
  {
    key: 'numbers',
    title: 'Card number',
    order: ['Numbered cards', 'Secret rares'],
    read: (index) => (i) => lists(isNumbered(setOf(index, i), index.cards[i][1]) ? 'Numbered cards' : 'Secret rares'),
  },
  { key: 'stages', title: 'Stage', order: ['Basic', 'Stage 1', 'Stage 2'], read: (index) => one(index.traits?.stage) },
  { key: 'hp', title: 'HP', order: HP.map(([name]) => name), read: (index) => index.traits && ((i) => (index.traits.hp[i] ? lists(HP.find(([, most]) => index.traits.hp[i] <= most)[0]) : NONE)) },
  // Japanese sets have no series listed.
  { key: 'series', title: 'Series', newest: true, read: (index) => index.lang !== 'ja' && ((i) => lists(setOf(index, i).series || 'Other')) },
  { key: 'years', title: 'Year', newest: true, read: (index) => (i) => (setOf(index, i).released ? lists(setOf(index, i).released.slice(0, 4)) : NONE) },
  { key: 'sets', title: 'Set', newest: true, read: (index) => (i) => lists(setOf(index, i).id), label: (index, key) => index.sets.find((set) => set.id === key)?.name ?? key },
  { key: 'artists', title: 'Artist', read: (index) => one(index.traits?.artist) },
];

/** Filters that mean nothing on the page of one set. */
export const ONE_SET = ['series', 'years', 'sets'];

export const NO_FILTERS = Object.fromEntries(FACETS.map(({ key }) => [key, NONE]));
export const filterCount = (filters) => Object.values(filters).reduce((sum, list) => sum + list.length, 0);
export const toggleFilter = (filters, group, key) => ({ ...filters, [group]: filters[group].includes(key) ? filters[group].filter((k) => k !== key) : [...filters[group], key] });

/** The filters that make sense in the other language too: names of sets, artists and rarities differ. */
export const acrossLanguages = (filters) => ({ ...filters, rarities: NONE, finishes: NONE, series: NONE, years: NONE, sets: NONE, artists: NONE });

const readers = new WeakMap(); // index -> Map of facet key -> how to read it
function readerOf(index, facet) {
  if (!readers.has(index)) readers.set(index, new Map());
  const made = readers.get(index);
  if (!made.has(facet.key)) made.set(facet.key, facet.read(index) || (() => NONE));
  return made.get(facet.key);
}
const labelOf = (index, facet, key) => facet.label?.(index, key) ?? key;

/** Every filter that's on, to show and take off one by one: [{ group, key, label, color }]. */
export const chosenFilters = (index, filters) => FACETS.flatMap((facet) => filters[facet.key].map((key) => ({ group: facet.key, key, label: labelOf(index, facet, key), color: colorOf(facet, key) })));
const colorOf = (facet, key) => (facet.key === 'types' ? TYPE_COLORS[key] : undefined);

/**
 * The cards among `positions` that pass: any one of the options chosen in a group, in every group.
 * about: { owned: Set of positions, price(position): dollars, null (none) or undefined (not known yet) }.
 */
export function narrow(index, positions, filters, about = {}) {
  const tests = FACETS.filter(({ key }) => filters[key].length).map((facet) => ({ read: readerOf(index, facet), chosen: new Set(filters[facet.key]) }));
  if (!tests.length) return positions;
  return positions.filter((i) => tests.every(({ read, chosen }) => read(i, about).some((key) => chosen.has(key))));
}

/**
 * The choices worth offering for `positions`: [{ key, title, options: [{ key, label, count, color }] }]. An option's
 * count is how many cards it would show with the other groups' filters as they are. Prices are always offered where they
 * can be looked up, so nothing moves when they arrive; until then their count is null.
 */
export function filterGroups(index, positions, filters, about = {}, leaveOut = NONE) {
  const groups = FACETS.filter(({ key }) => !leaveOut.includes(key)).map((facet) => ({
    facet,
    read: readerOf(index, facet),
    chosen: filters[facet.key].length ? new Set(filters[facet.key]) : null,
    counts: new Map([...(facet.key === 'prices' && about.price ? PRICES.map(([name]) => name) : NONE), ...filters[facet.key]].map((key) => [key, 0])),
    newest: new Map(),
    without: false, // some cards have none of its options
  }));
  const add = ({ counts }, values, n) => {
    for (const key of values) counts.set(key, (counts.get(key) || 0) + n);
  };
  const has = new Array(groups.length);
  let priced = false;
  for (const i of positions) {
    let failed = 0;
    let only = null;
    groups.forEach((group, at) => {
      has[at] = group.read(i, about);
      if (!has[at].length) group.without = true;
      if (group.facet.key === 'prices' && has[at].length) priced = true;
      if (group.facet.newest) for (const key of has[at]) group.newest.set(key, Math.max(group.newest.get(key) ?? 0, Number(String(setOf(index, i).released ?? '0').replaceAll('-', ''))));
      if (!group.chosen || has[at].some((key) => group.chosen.has(key))) return;
      if (group.facet.key === 'prices' && !has[at].length) return; // not looked up, so it may well pass
      failed += 1;
      only = group;
    });
    groups.forEach((group, at) => add(group, has[at], failed === 0 || (failed === 1 && only === group) ? 1 : 0));
  }
  return groups
    // A group with one option that every card has wouldn't narrow anything down.
    .filter(({ counts, without, chosen }) => counts.size > 1 || (counts.size && without) || chosen)
    .map(({ facet, counts, newest }) => {
      const order = new Map((facet.order ?? NONE).map((key, at) => [key, at]));
      const options = [...counts].map(([key, count]) => ({ key, label: labelOf(index, facet, key), count: facet.key === 'prices' && !priced ? null : count, color: colorOf(facet, key) }));
      options.sort((a, b) => (order.get(a.key) ?? 999) - (order.get(b.key) ?? 999) || (facet.newest ? newest.get(b.key) - newest.get(a.key) : b.count - a.count) || a.label.localeCompare(b.label));
      return { key: facet.key, title: facet.title, options };
    });
}

// ---- Sorting ----

const byPrice = (direction) => (index, positions, { price }) => {
  const worth = new Map(positions.map((i) => [i, price?.(i) ?? null]));
  // Cards without a price go last either way.
  return [...positions].sort((a, b) => (worth.get(a) == null) - (worth.get(b) == null) || direction * (worth.get(a) - worth.get(b)));
};
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const byName = (index, positions) => [...positions].sort((a, b) => collator.compare(index.cards[a][2], index.cards[b][2]));
const byRarity = (index, positions) => {
  const rank = (i) => (index.cards[i][3] < 0 ? -1 : rarityRank.get(rarityName(index.rarities[index.cards[i][3]])) ?? -1);
  return [...positions].sort((a, b) => rank(b) - rank(a));
};
const byDate = (direction) => (index, positions) => {
  const date = (i) => setOf(index, i).released;
  return [...positions].sort((a, b) => !date(a) - !date(b) || direction * String(date(a)).localeCompare(String(date(b))));
};

const SHARED_SORTS = [
  { key: 'dearest', label: 'Highest price', prices: true, sort: byPrice(-1) },
  { key: 'cheapest', label: 'Lowest price', prices: true, sort: byPrice(1) },
  { key: 'rarity', label: 'Rarest', sort: byRarity },
  { key: 'name', label: 'Name', sort: byName },
];
const asFound = (index, positions) => positions;
/** On a set's page. */
export const SET_SORTS = [{ key: 'found', label: 'Card number', sort: asFound }, ...SHARED_SORTS];
/** On the Search tab, for what was typed. */
export const SEARCH_SORTS = [{ key: 'found', label: 'Best match', sort: asFound }, ...SHARED_SORTS, { key: 'newest', label: 'Newest set', sort: byDate(-1) }, { key: 'oldest', label: 'Oldest set', sort: byDate(1) }];
/** On the Search tab, with filters alone. */
export const BROWSE_SORTS = [{ key: 'found', label: 'Newest set', sort: asFound }, ...SEARCH_SORTS.filter(({ key }) => key !== 'found' && key !== 'newest')];
export const sortOf = (key) => SEARCH_SORTS.find((s) => s.key === key) ?? SEARCH_SORTS[0];

export const sortCards = (index, positions, key, about = {}) => sortOf(key).sort(index, positions, about);

// ---- Finding ----

const everyCard = new WeakMap();
/** Every card, newest set first. */
export function allCards(index) {
  if (!everyCard.has(index)) everyCard.set(index, byDate(-1)(index, index.cards.map((_, i) => i)));
  return everyCard.get(index);
}

const texts = new WeakMap(); // index -> Map of position -> the text a search looks through
function textOf(index, i) {
  if (!texts.has(index)) texts.set(index, new Map());
  const made = texts.get(index);
  if (!made.has(i)) {
    const [, number, name, rarity, , , local] = index.cards[i];
    const artist = index.traits?.artist?.names[index.traits.artist.of[i]];
    made.set(i, ` ${[name, local, rarity >= 0 && rarityName(index.rarities[rarity]), artist].filter(Boolean).map(fold).join(' ')} ${normNumber(number)} `);
  }
  return made.get(i);
}
// A Japanese word can be anywhere in a name; others are at the start of a word.
const starts = (text, word) => text.includes(/[a-z0-9]/.test(word) ? ` ${word}` : word);
const slips = (word) => (/\d/.test(word) || word.length < 4 ? 0 : word.length < 7 ? 1 : 2);

/** The cards of a set that match what was typed (a name, a number, a rarity or an artist), in the same order. */
export function findInSet(index, positions, typed) {
  const words = searchWords(typed);
  if (!words.length) return positions;
  // "#4" and "4/102" are a whole number; a plain 4 may be the start of one.
  const whole = /#\S*\d|\d\//.test(typed);
  const fits = (text, word) => (whole && /\d/.test(word) ? text.includes(` ${word} `) : starts(text, word));
  const found = positions.filter((i) => words.every((w) => fits(textOf(index, i), w)));
  if (found.length) return found;
  // Nothing: perhaps it's misspelt.
  return positions.filter((i) => {
    const text = textOf(index, i);
    const name = fold(index.cards[i][2]).split(' ');
    return words.every((w) => starts(text, w) || (slips(w) && name.some((n) => distance(w, n, slips(w)) <= slips(w))));
  });
}
