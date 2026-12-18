// What the search filters go by: what kind of card each one is, its energy type, stage, HP, artist and finishes.
// Stored in a catalogue file as `traits` (format: shared/search.js).
import { fold } from '../shared/search.js';

const TYPES = ['Grass', 'Fire', 'Water', 'Lightning', 'Psychic', 'Fighting', 'Darkness', 'Metal', 'Fairy', 'Dragon', 'Colorless'];
const FINISHES = ['Not foil', 'Holo', 'Reverse holo', '1st Edition', 'Poké Ball', 'Master Ball', 'Stamped'];
const STAGES = { Stage1: 'Stage 1', Stage2: 'Stage 2', 'LEVEL-UP': 'LV.X', 'Level Up': 'LV.X', MEGA: 'Mega', RESTORED: 'Restored' };
const TRAINERS = ['Supporter', 'Item', 'Stadium', 'Tool'];
const BASIC_ENERGY = new RegExp(`^(basic )?(${TYPES.join('|')}) energy$`, 'i');

// Names in order of first use, and each card's place among them; -1 when it isn't known.
function column(values) {
  const names = [];
  const places = new Map();
  const of = values.map((value) => {
    if (value == null) return -1;
    if (!places.has(value)) places.set(value, names.push(value) - 1);
    return places.get(value);
  });
  return { names, of };
}
// For what a card can have several of: the sum of 2 to the power of each one's place.
const several = (names, lists) => ({ names, of: lists.map((list) => names.reduce((sum, name, at) => sum + (list.includes(name) ? 2 ** at : 0), 0)) });

function kindOf(name, { category, trainerType } = {}) {
  if (category === 'Pokemon') return 'Pokémon';
  if (category === 'Trainer') return TRAINERS.includes(trainerType) ? trainerType : 'Other Trainer';
  if (category === 'Energy') return BASIC_ENERGY.test(name) ? 'Basic Energy' : 'Special Energy';
  return null;
}

// One spelling for each artist ("AKIRA EGAWA" and "Akira Egawa"): the one used most.
function artists(rows) {
  const spellings = new Map();
  for (const { traits } of rows) {
    const name = traits?.illustrator?.trim();
    if (!name || !fold(name)) continue;
    const counts = spellings.get(fold(name)) || new Map();
    spellings.set(fold(name), counts.set(name, (counts.get(name) || 0) + 1));
  }
  const best = new Map([...spellings].map(([key, counts]) => [key, [...counts].sort((a, b) => b[1] - a[1])[0][0]]));
  return rows.map(({ traits }) => best.get(fold(traits?.illustrator)) ?? null);
}

const readable = (rows) =>
  rows.map(({ name, traits = {} }) => {
    const kind = kindOf(name, traits);
    const pokemon = kind === 'Pokémon';
    return { kind, types: pokemon ? traits.types || [] : [], stage: pokemon && traits.stage ? STAGES[traits.stage] || traits.stage : null, hp: pokemon ? traits.hp || null : null };
  });

const pack = (rows, finishes, artist) => ({
  kind: column(rows.map((r) => r.kind)),
  type: several(TYPES, rows.map((r) => r.types)),
  stage: column(rows.map((r) => r.stage)),
  hp: rows.map((r) => r.hp || 0),
  finish: several(FINISHES, finishes),
  ...(artist ? { artist: column(artist) } : null),
});

/** rows: each card's { name, traits (from crawl-tcgdex.mjs), finishes: 'normal' | 'holo' | 'reverse', printings }, in catalogue order. */
export function englishTraits(rows) {
  const finishes = rows.map(({ finishes: plain, printings }) => [
    ...[...plain].map((f) => ({ normal: 'Not foil', holo: 'Holo', reverse: 'Reverse holo' })[f]),
    ...(printings.some((p) => p.firstEdition) ? ['1st Edition'] : []),
    ...['Poké Ball', 'Master Ball'].filter((ball) => printings.some((p) => p.name === ball)),
    ...(printings.some((p) => p.stamped) ? ['Stamped'] : []),
  ]);
  return pack(readable(rows), finishes, artists(rows));
}

const day = (date) => (date ? Date.parse(date) / 86400000 : null);
const japaneseName = (name) => fold(name).replace(/^nidoran m$/, 'nidoran male').replace(/^nidoran f$/, 'nidoran female');

/**
 * rows: each Japanese card's { name, plain (its name alone), hp, released }. The rest is what the English card of that
 * name has (`english`: rows as for englishTraits, with `released` too). Where there are several, some Pokémon have been
 * different types over the years, so it's the one with the same HP, released closest to it.
 */
export function japaneseTraits(rows, english) {
  const cards = readable(english).map((r, i) => ({ ...r, name: fold(english[i].name), day: day(english[i].released) }));
  const byName = Map.groupBy(cards.filter((r) => r.kind), (r) => r.name);
  const read = rows.map(({ plain, hp, released }) => {
    // A "Falkner's Pidgeot" that never came out in English is at least a Pidgeot.
    const names = [plain, plain.replace(/^.*['’]s |^Dark /, '').replace(/ (LV\.X|Star)$/, '')].map(japaneseName);
    const same = byName.get(names[0]) ?? (hp ? byName.get(names[1]) : null) ?? [];
    const date = day(released);
    const apart = (r) => (date == null || r.day == null ? 0 : Math.abs(r.day - date));
    const wrong = (r) => Number(Boolean(hp) && r.hp !== hp);
    const best = same.reduce((a, b) => (a && (wrong(a) - wrong(b) || apart(a) - apart(b)) <= 0 ? a : b), null);
    if (!hp && !best) return { kind: null, types: [], stage: null, hp: null };
    if (!hp && best.kind !== 'Pokémon') return best;
    return { kind: 'Pokémon', types: best?.types ?? [], stage: best?.stage ?? null, hp };
  });
  const finishes = rows.map(({ name }) =>
    [/reverse|mirror/i.test(name) && 'Reverse holo', /pok[eé] ball (pattern|reverse|holo|mirror)/i.test(name) && 'Poké Ball', /master ball (pattern|reverse|holo|mirror)/i.test(name) && 'Master Ball', /stamped|staff/i.test(name) && 'Stamped'].filter(Boolean),
  );
  return pack(read, finishes);
}
