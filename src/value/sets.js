// How much of a set someone owns. `set` is a set from the catalogue file:
// { id, total (printed count, or null), totalAll (with secret cards), counts: { normal, holo, reverse, firstEd } }.
import { copies } from './money';

const progress = (owned, total) => {
  const have = total ? Math.min(owned, total) : owned;
  return { owned: have, total, percent: total ? Math.floor((have / total) * 100) : 0, complete: total > 0 && have >= total };
};

/** A set's numbered cards are 1 to `total`; secret rares come after, and lettered numbers (TG05) sit outside it. */
export const isNumbered = (set, number) => {
  if (!set.total || (set.totalAll || 0) <= set.total) return true;
  return /^\d+[a-z]?$/i.test(String(number)) && parseInt(number, 10) <= set.total;
};

// Every printing of every card, or null when the catalogue can't say. Older sets have none listed,
// or count each reprint run (102 Base Set cards make 415).
function masterTotal({ counts = {}, total, totalAll }) {
  const printings = (counts.normal || 0) + (counts.holo || 0) + (counts.reverse || 0);
  return counts.firstEd || !printings || printings < (totalAll || total) ? null : printings;
}

/**
 * Three counts for one set:
 *   numbered  the cards in the printed count (x/165)
 *   all       every card, secret rares included
 *   master    every card in every printing, or null when that isn't known
 */
export function setProgress(set, items) {
  const cards = new Map();
  const printings = new Set();
  for (const item of items) {
    if (!item.cardId || item.setId !== set.id || !copies(item)) continue;
    cards.set(item.cardId, item.number);
    printings.add(`${item.cardId}|${item.variant || item.finish}`);
  }
  const everyCard = Math.max(set.totalAll || 0, set.total || 0);
  const numbered = progress([...cards.values()].filter((n) => isNumbered(set, n)).length, set.total || everyCard);
  const master = masterTotal(set);
  return {
    numbered,
    all: progress(cards.size, everyCard),
    master: master && progress(printings.size, master),
    missing: numbered.total - numbered.owned,
  };
}

/** The sets someone has started, closest to complete first. */
export function startedSets(sets, items) {
  const bySet = new Map();
  for (const item of items) {
    if (!item.setId) continue;
    if (!bySet.has(item.setId)) bySet.set(item.setId, []);
    bySet.get(item.setId).push(item);
  }
  return sets
    .filter((set) => bySet.has(set.id))
    .map((set) => ({ set, ...setProgress(set, bySet.get(set.id)) }))
    .filter((row) => row.all.owned > 0)
    .sort((a, b) => b.numbered.percent - a.numbered.percent || b.all.owned - a.all.owned);
}
