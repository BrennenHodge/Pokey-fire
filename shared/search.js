// Card search over the static catalogue files (public/data/catalogue-<lang>.json, written by
// scripts/build-catalogue.mjs). The app runs it on the phone, so it works offline; the server runs
// the same code for /api/search and for matching scans.
//
// Catalogue file: { v, lang, built, rarities, sets, cards, traits? }
//   sets   [{ id, name, nameLocal?, code, codes, series, serie, total, totalAll, released, logo, symbol, counts }]
//   cards  [[setIndex, number, name, rarityIndex | -1, hasImage, productId?, nameLocal?], ...] in set order
//   traits { kind, stage, artist?: { names, of }, type, finish: { names, of }, hp }, what the filters go by (src/sets/filters.js).
//          Every list is in the order of `cards`. `of` gives a card's place in `names` (-1: not known); for type and
//          finish, of which a card can have several, the sum of 2 to the power of each place. hp is 0 when it has none.
//
// Card ids       English `<set id>-<number>`, Japanese `jp-<TCGplayer product id>`.
// Image rules    hasImage 1 = TCGdex: <https://assets.tcgdex.net>/<lang>/<serie>/<set>/<number> (English), or the
//                path in set.images + the number (Japanese); add /low.webp or /high.webp.
//                hasImage 2 = TCGplayer's product picture for productId. 0 = no picture.
//
// Ranking: cards that match the most words of the query come first, then better matches (the name
// counts most, then number, set code, set name). Ties go to secret rares and to newer sets, because
// those are the cards people look up; jumbo cards, decks and other oddities go last.

import { REPRINTS } from './reprints.js';

const TCGDEX_IMAGES = 'https://assets.tcgdex.net';
const CJK = /[぀-ヿ㐀-鿿]/;

/** True for a query written in Japanese, which can only match Japanese cards. */
export const isJapanese = (text) => CJK.test(text || '');

/** Lower case, no accents, no punctuation: "Farfetch’d" and "farfetchd" become the same text. */
export function fold(text) {
  return String(text ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’'`´.]/g, (ch) => (ch === '.' ? ' ' : ''))
    .replace(/[★☆⭐]/g, ' star ')
    .replace(/δ/g, ' delta ')
    .replace(/♂/g, ' male ')
    .replace(/♀/g, ' female ')
    .replace(/[^a-z0-9぀-ヿ㐀-鿿]+/g, ' ')
    .trim();
}

/** A printed number as it is compared: "025" = "25", "SWSH020" = "swsh20". */
export const normNumber = (n) => fold(n).replace(/ /g, '').replace(/^([a-z]*)0+(?=\d)/, '$1');

const wordsOf = (text) => fold(text).split(' ').filter(Boolean);

// Words people add that rarely say which card they mean. They still score when they match
// ("Rare Candy", "Pokémon Catcher"), but a card isn't dropped for lacking them.
const FILLER = new Set(
  ('a an and the of in from with for card cards pokemon tcg set series price prices value worth mint nm holo foil reverse english japanese ' +
    'promo alt alternate art full secret rare gold rainbow illustration special sir sar ir ar first edition 1st unlimited shadowless').split(' ')
);
const SECRET_WORDS = new Set('alt alternate art full secret gold rainbow illustration special sir sar ir ar'.split(' '));
// Words that stand for other words.
const SYNONYMS = { '25th': ['celebrations'], anniversary: ['celebrations', 'celebration'], zard: ['charizard'], energies: ['energy'], gg: ['galarian'], tg: ['trainer'] };
const NICKNAMES = [
  [/\bmoonbreon\b/, 'umbreon vmax 215/203'],
  [/\bbubble mew\b/, 'mew ex 232/91'],
  [/\bgod pack mew\b/, 'mew ex 205/165'],
  [/\bvan gogh\b( pikachu)?|\bpikachu van gogh\b/, 'pikachu with grey felt hat'],
  [/\bbirthday pikachu\b/, 'pikachu basep 24'],
];
const ODD_SETS = /jumbo|trainer kit|mcdonald|sample|world championship|battle academy|my first battle|start deck|starter/i;

/** Splits a query into words and the printed number ("199/165", "#199", "TG29/TG30"). */
export function parseQuery(query) {
  let text = String(query ?? '').slice(0, 100).toLowerCase();
  for (const [pattern, meaning] of NICKNAMES) text = text.replace(pattern, meaning);
  let number = null;
  let total = null;
  // Printed as number/total: pull it out before punctuation is dropped.
  text = text.replace(/#?\b([a-z]{0,4}\d{1,4}[a-z]?)\s?\/\s?([a-z]{0,4}(\d{1,4}))\b/, (_, n, _t, t) => {
    number = normNumber(n);
    total = Number(t);
    return ' ';
  });
  if (!number) {
    text = text.replace(/(?:#|\bno\.?\s?)([a-z]{0,4}\d{1,4}[a-z]?)\b/, (_, n) => {
      number = normNumber(n);
      return ' ';
    });
  }
  return { words: wordsOf(text).slice(0, 10), number, total };
}

/** Damerau-Levenshtein distance, giving up (returning max + 1) once it passes `max`. */
export function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const same = a[i - 1] === b[j - 1];
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
      if (row[j] < best) best = row[j];
    }
    if (best > max) return max + 1;
    before = prev;
    prev = row;
  }
  return prev[b.length];
}

const addTo = (map, key, value) => {
  const list = map.get(key);
  if (!list) map.set(key, [value]);
  else if (list[list.length - 1] !== value) list.push(value);
};

// TCGdex calls 151 "sv03.5"; other card databases and collectors write "sv3pt5".
function codesOf(set) {
  const id = set.id.toLowerCase();
  const short = id.replace(/^([a-z]+)0+(?=\d)/, '$1');
  const forms = [id, short, short.replace('.5', 'pt5'), short.replace('.', ''), set.code, ...(set.codes || [])];
  return [...new Set(forms.filter(Boolean).map((c) => fold(c).replace(/ /g, '')))];
}

/** Prepares a catalogue file for searching (about 40 ms for the English one on a computer, far more on a phone). */
export function buildIndex(catalogue) {
  const steps = indexing(catalogue);
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}

/** buildIndex in slices of a few milliseconds, so a phone keeps answering taps while it works. */
export async function buildIndexInSlices(catalogue, sliceMs = 8) {
  const steps = indexing(catalogue);
  let began = Date.now();
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
    if (Date.now() - began >= sliceMs) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      began = Date.now();
    }
  }
}

// Pauses (yields) every few hundred cards; buildIndex never stops at them.
function* indexing(catalogue) {
  const { sets, cards, rarities, lang } = catalogue;
  const names = new Map(); // word -> card positions
  const joined = new Map(); // two neighbouring words run together ("hooh") -> card positions
  const numbers = new Map(); // printed number -> card positions
  const setWords = new Map(); // word -> set positions
  const codes = new Map(); // set code -> set positions
  const rarityWords = new Map(); // word -> rarity positions
  const ids = new Map(); // card id -> position
  const setCards = sets.map(() => []);
  const byRarity = rarities.map(() => []);
  const nameWords = new Uint8Array(cards.length);
  const boost = new Float32Array(cards.length);
  const secret = new Uint8Array(cards.length);
  const local = lang === 'ja' ? cards.map((c) => fold(c[6] || '')) : null;

  const setWordCount = sets.map((set, s) => {
    const words = [...wordsOf(set.name), ...wordsOf(set.nameLocal)];
    for (const w of new Set([...words, ...wordsOf(set.series)])) addTo(setWords, w, s);
    for (const code of codesOf(set)) addTo(codes, code, s);
    return Math.max(1, wordsOf(set.name).length);
  });
  rarities.forEach((name, r) => wordsOf(name).forEach((w) => addTo(rarityWords, w, r)));

  const years = sets.map((s) => Number(String(s.released || '').slice(0, 4)) || 1996);
  for (let i = 0; i < cards.length; i += 1) {
    if (i % 500 === 499) yield;
    const [s, number, name, rarity, hasImage] = cards[i];
    const set = sets[s];
    ids.set(idOf(lang, set, cards[i]), i);
    setCards[s].push(i);
    if (rarity >= 0) byRarity[rarity].push(i);
    const words = wordsOf(name);
    nameWords[i] = Math.max(1, words.length);
    for (let w = 0; w < words.length; w += 1) {
      addTo(names, words[w], i);
      if (w) addTo(joined, words[w - 1] + words[w], i);
    }
    const n = normNumber(number);
    addTo(numbers, n, i);
    secret[i] = set.total > 0 && Number(n) > set.total ? 1 : 0;
    boost[i] = (years[s] - 1996) / 40 + (secret[i] ? 0.8 : 0) + (hasImage ? 0.2 : 0) - (ODD_SETS.test(set.name) ? 1 : 0);
  }
  yield;
  // Found by the number printed on them too.
  const reprints = new Map(); // card position -> printed total
  for (const { id, number, setTotal } of REPRINTS) {
    const i = ids.get(id);
    if (i === undefined) continue;
    addTo(numbers, normNumber(number), i);
    reprints.set(i, setTotal);
  }
  return {
    lang, version: catalogue.v, sets, cards, rarities, traits: catalogue.traits ?? null, names, joined, numbers, setWords, codes, rarityWords, ids,
    setCards, byRarity, nameWords, setWordCount, boost, secret, local, reprints,
    sortedNames: [...names.keys()].sort(), sortedSetWords: [...setWords.keys()].sort(),
  };
}

function idOf(lang, set, card) {
  return lang === 'ja' ? `jp-${card[5]}` : `${set.id}-${card[1]}`;
}

/** Picture addresses for the card at a position: { small, large } or null. */
export function imageOf(index, i) {
  const [s, number, , , hasImage, productId] = index.cards[i];
  const set = index.sets[s];
  if (hasImage === 1) {
    const base = index.lang === 'ja' ? `${TCGDEX_IMAGES}/ja/${set.images}/${encodeURIComponent(number)}` : `${TCGDEX_IMAGES}/en/${set.serie}/${set.id}/${encodeURIComponent(number)}`;
    return { small: `${base}/low.webp`, large: `${base}/high.webp` };
  }
  if (hasImage === 2) {
    const base = `https://tcgplayer-cdn.tcgplayer.com/product/${productId}`;
    return { small: `${base}_200w.jpg`, large: `${base}_in_1000x1000.jpg` };
  }
  return null;
}

/** The card at a position as the app shows it in a list. */
export function briefAt(index, i) {
  const [s, number, name, rarity] = index.cards[i];
  const set = index.sets[s];
  return {
    id: idOf(index.lang, set, index.cards[i]),
    lang: index.lang,
    name,
    number,
    setId: set.id,
    setName: set.name,
    setTotal: set.total || null,
    image: imageOf(index, i)?.small ?? null,
    rarity: rarity >= 0 ? index.rarities[rarity] : null,
  };
}

/** One card by id, or null. */
export function briefOf(index, id) {
  const i = index.ids.get(id);
  return i === undefined ? null : briefAt(index, i);
}

/** Every card of a set, in printed order. */
export function cardsInSet(index, setId) {
  const s = index.sets.findIndex((set) => set.id === setId);
  return s < 0 ? [] : index.setCards[s].map((i) => briefAt(index, i));
}

// Words in a sorted list that start with `prefix`.
function withPrefix(sorted, prefix) {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < prefix) lo = mid + 1;
    else hi = mid;
  }
  const out = [];
  while (lo < sorted.length && sorted[lo].startsWith(prefix)) out.push(sorted[lo++]);
  return out;
}

// Dictionary words a typed word could be a misspelling of.
function nearWords(sorted, word) {
  const max = word.length >= 7 ? 2 : word.length >= 4 ? 1 : 0;
  if (!max || /^\d+$/.test(word)) return [];
  let best = max + 1;
  let out = [];
  for (const candidate of sorted) {
    if (candidate.length < 3) continue;
    const d = distance(word, candidate, Math.min(best, max));
    if (d > max || d > best) continue;
    if (d < best) [best, out] = [d, []];
    out.push([candidate, d]);
  }
  return out;
}

const NAME = 10;
const NUMBER = 9;
const CODE = 8;
const SET = 7;
const RARITY = 4;
const TOTAL = 6;

// Everything one query word (with its synonyms) matches, reported through hit(kind, position, quality).
// Returns whether the word is known at all.
function matchWord(index, word, isLast, hit) {
  let known = false;
  const use = (kind, list, quality) => {
    if (!list) return;
    known = true;
    for (const p of list) hit(kind, p, quality);
  };
  for (const w of [word, ...(SYNONYMS[word] || [])]) {
    use('name', index.names.get(w), 1);
    use('joined', index.joined.get(w), 1);
    use('set', index.setWords.get(w), 1);
    use('code', index.codes.get(w), 1);
    use('rarity', index.rarityWords.get(w), 1);
    if (/\d/.test(w)) use('number', index.numbers.get(normNumber(w)), 1);
  }
  // "pal203": a set code and a number run together.
  const run = word.match(/^([a-z][a-z0-9]*?)(\d{1,3})$/);
  if (run && !known && index.codes.has(run[1])) {
    for (const s of index.codes.get(run[1])) {
      for (const i of index.setCards[s]) if (normNumber(index.cards[i][1]) === normNumber(run[2])) use('number', [i], 1);
    }
  }
  if (word.length >= 2 && !/^\d+$/.test(word)) {
    // A word still being typed; earlier words are more likely complete, so their prefixes count less.
    const quality = isLast ? 0.75 : 0.6;
    for (const w of withPrefix(index.sortedNames, word)) if (w !== word) use('name', index.names.get(w), quality);
    for (const w of withPrefix(index.sortedSetWords, word)) if (w !== word) use('set', index.setWords.get(w), quality);
  }
  if (!known) {
    for (const [w, d] of nearWords(index.sortedNames, word)) use('name', index.names.get(w), 0.8 - d * 0.1);
    for (const [w, d] of nearWords(index.sortedSetWords, word)) use('set', index.setWords.get(w), 0.8 - d * 0.1);
  }
  return known;
}

// "charizardex", "darkcharizard": one typed word that is really two.
function splitRunOn(index, word) {
  if (word.length < 6 || index.names.has(word) || index.joined.has(word) || index.codes.has(word) || index.numbers.has(normNumber(word))) return [word];
  for (let at = word.length - 1; at >= 1; at -= 1) {
    const [a, b] = [word.slice(0, at), word.slice(at)];
    if (a.length >= 3 && index.names.has(a) && (index.names.has(b) || /^\d+$/.test(b))) return [a, b];
  }
  return [word];
}

/**
 * Cards matching a query, best first: { results: [Brief], total }.
 * `lang`, when given, must be the language of the index: a search never crosses languages.
 */
export function search(index, query, { lang, limit = 30, offset = 0 } = {}) {
  const empty = { results: [], total: 0 };
  if (lang && lang !== index.lang) return empty;
  const ranked = rank(index, parseQuery(query));
  return { results: ranked.slice(offset, offset + limit).map(({ i }) => briefAt(index, i)), total: ranked.length };
}

/** Positions of the cards matching a parsed query, best first: [{ i, score }]. */
export function rank(index, { words: typed, number, total }) {
  const all = typed.flatMap((w) => (CJK.test(w) ? [w] : splitRunOn(index, w)));
  // "Pikachu Master Ball" is a Pikachu, not the Trainer card.
  const ball = all.findIndex((w, at) => w === 'ball' && ['master', 'poke'].includes(all[at - 1]));
  const words = all.slice(0, ball - 1).some((w) => ball > 0 && !FILLER.has(w) && index.names.has(w)) ? all.filter((_, at) => at !== ball && at !== ball - 1) : all;
  const firstEdition = words.includes('edition') && (words.includes('1st') || words.includes('first'));
  // With nothing but filler words ("rare", "pokemon"), they are the query.
  const allFiller = !number && words.every((w) => FILLER.has(w));
  const size = index.cards.length;
  const score = new Float32Array(size);
  const needed = new Uint8Array(size);
  const nameHits = new Uint8Array(size);
  const setHits = new Uint8Array(size);
  const best = new Float32Array(size);
  const lastNameHit = new Int16Array(size).fill(-1);
  const lastSetHit = new Int16Array(size).fill(-1);

  const settle = (counts) => {
    for (let i = 0; i < size; i += 1) {
      if (!best[i]) continue;
      score[i] += best[i];
      if (counts) needed[i] += 1;
      best[i] = 0;
    }
  };
  const raise = (i, value) => {
    if (value > best[i]) best[i] = value;
  };

  words.forEach((word, at) => {
    if (CJK.test(word)) {
      if (index.local) {
        for (let i = 0; i < size; i += 1) {
          if (!index.local[i].includes(word)) continue;
          raise(i, NAME);
          if (index.local[i] === word) nameHits[i] = index.nameWords[i];
        }
      }
      settle(true);
      return;
    }
    matchWord(index, word, at === words.length - 1, (kind, p, quality) => {
      if (kind === 'name' || kind === 'joined') {
        raise(p, NAME * quality);
        if (quality > 0.75 || quality < 0.6) {
          // Counted once per query word, so synonyms can't inflate it.
          if (lastNameHit[p] !== at) nameHits[p] += kind === 'joined' ? 2 : 1;
          lastNameHit[p] = at;
        }
      } else if (kind === 'number') raise(p, NUMBER);
      else if (kind === 'rarity') for (const i of index.byRarity[p]) raise(i, RARITY);
      else {
        const value = (kind === 'code' ? CODE : SET) * quality;
        for (const i of index.setCards[p]) {
          raise(i, value);
          if (quality === 1 && lastSetHit[i] !== at) {
            setHits[i] += 1;
            lastSetHit[i] = at;
          }
        }
      }
    });
    settle(allFiller || !FILLER.has(word));
    if (SECRET_WORDS.has(word)) for (let i = 0; i < size; i += 1) if (score[i] && index.secret[i]) score[i] += 3;
  });
  // "Black White Rare" in full is the rarity, not the Black & White sets.
  index.rarities.forEach((name, r) => {
    if (fold(name).includes(' ') && ` ${words.join(' ')} `.includes(` ${fold(name)} `)) for (const i of index.byRarity[r]) if (score[i]) score[i] += NAME;
  });
  if (number) {
    for (const i of index.numbers.get(number) || []) raise(i, NUMBER);
    settle(true);
  }

  let most = 0;
  for (let i = 0; i < size; i += 1) if (needed[i] > most) most = needed[i];
  if (!most) return [];
  const out = [];
  for (let i = 0; i < size; i += 1) {
    if (needed[i] !== most) continue;
    const s = index.cards[i][0];
    let value = score[i] + index.boost[i];
    value += 4 * Math.min(1, nameHits[i] / index.nameWords[i]);
    value += 3 * Math.min(1, setHits[i] / index.setWordCount[s]);
    // The original comes before its reprints.
    if (total) value += index.sets[s].total === total ? TOTAL : index.reprints.get(i) === total ? TOTAL - 2 : 0;
    if (firstEdition && index.sets[s].counts?.firstEd) value += SET;
    if (words.includes('shadowless') && index.sets[s].id === 'base1') value += SET;
    out.push({ i, score: value });
  }
  return out.sort((a, b) => b.score - a.score || b.i - a.i);
}
