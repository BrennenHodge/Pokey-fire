// Finding sets and cards: the logic behind the Search tab and the set pages.
import { briefAt, distance, fold, parseQuery, rank } from '../../shared/search.js';

export const MAX_RECENT = 8;

/** The card at a position in the index. Remembered, so a list row can tell whether it changed. */
const cards = new WeakMap();
export function cardAt(index, i) {
  if (!cards.has(index)) cards.set(index, new Map());
  const made = cards.get(index);
  if (!made.has(i)) made.set(i, briefAt(index, i));
  return made.get(i);
}

/** Positions of the cards matching what was typed, best first. */
export const findCards = (index, text) => rank(index, parseQuery(text)).map(({ i }) => i);

/** Recent searches, newest first, with this one added. Words typed on the way to a longer search are dropped. */
export function rememberSearch(recent, text) {
  const search = text.trim().replace(/\s+/g, ' ').slice(0, 60);
  if (search.length < 2) return recent || [];
  const typed = search.toLowerCase();
  return [search, ...(recent || []).filter((r) => !typed.startsWith(r.toLowerCase()))].slice(0, MAX_RECENT);
}

/** A search that would find something, when this one's spelling doesn't; null if there's none close. */
export function suggestSpelling(index, text) {
  let changed = false;
  const words = parseQuery(text).words.map((word) => {
    if (word.length < 4 || index.names.has(word) || /\d/.test(word)) return word;
    let best = null;
    let bestDistance = Math.min(3, Math.ceil(word.length / 3)) + 1;
    for (const name of index.sortedNames) {
      if (name.length < 4) continue;
      const d = distance(word, name, bestDistance - 1);
      // Between equally close names, one that starts the same way.
      if (d < bestDistance || (d === bestDistance && best && best[0] !== word[0] && name[0] === word[0])) [best, bestDistance] = [name, d];
    }
    if (best) changed = true;
    return best || word;
  });
  const suggestion = words.join(' ');
  return changed && findCards(index, suggestion).length ? suggestion : null;
}

/** The progress a list shows for a set (see value/sets.js): its numbered cards, unless only secret ones are owned. */
export const listProgress = ({ numbered, all }) => (numbered.owned ? numbered : all);

const UNDATED = 'Other sets';

/** Sets newest first in groups, [{ title, sets }]: by series, or by year for Japanese sets (which have none listed). */
export function groupSets({ sets, lang }) {
  const dated = sets.map((set, at) => ({ set, at, date: set.released || '' })).sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at);
  const groups = new Map();
  for (const { set, date } of dated) {
    const title = lang === 'ja' ? date.slice(0, 4) || UNDATED : set.series || UNDATED;
    if (!groups.has(title)) groups.set(title, []);
    groups.get(title).push(set);
  }
  return [...groups].map(([title, list]) => ({ title, sets: list }));
}

// 4: the whole name or code, 3: how the name starts, 2: how its words start, 0: no match.
function setMatch(set, text, words) {
  const name = fold(set.name);
  const codes = [set.code, ...(set.codes || []), set.id].filter(Boolean).map(fold);
  if (name === text || fold(set.nameLocal) === text || codes.includes(text)) return 4;
  if (name.startsWith(text)) return 3;
  const own = [...name.split(' '), ...fold(set.nameLocal).split(' '), ...fold(set.series).split(' '), ...codes];
  if (words.every((w) => own.some((o) => o.startsWith(w)))) return 2;
  return 0;
}

/** Sets matching what was typed, best first. `strict` leaves out those that only share a word. */
export function findSets(sets, typed, { strict = false, limit = Infinity } = {}) {
  const text = fold(typed);
  if (text.length < (strict ? 3 : 1)) return [];
  const words = text.split(' ');
  return sets
    .map((set) => ({ set, score: setMatch(set, text, words) }))
    .filter(({ score }) => score >= (strict ? 3 : 1))
    .sort((a, b) => b.score - a.score || String(b.set.released).localeCompare(String(a.set.released)))
    .slice(0, limit)
    .map(({ set }) => set);
}

export function inRows(list, columns) {
  const rows = [];
  for (let i = 0; i < list.length; i += columns) rows.push(list.slice(i, i + columns));
  return rows;
}

/** Copies owned of each card: Map of card id -> count. */
export function ownedCounts(items) {
  const counts = new Map();
  for (const { cardId, quantity } of items) if (cardId) counts.set(cardId, (counts.get(cardId) || 0) + quantity);
  return counts;
}
