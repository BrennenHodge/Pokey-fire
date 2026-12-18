// Decides which catalogue card a reading of a photo means, and how sure we are.
import { REPRINTS } from '../../shared/reprints.js';
import { briefOf, distance, fold, isJapanese, normNumber } from '../../shared/search.js';
import { needsChoice, suggestVariant } from '../../shared/variants.js';
import { candidatesFor, getCards, loadIndex } from './catalogue.js';

const MAX_MATCHES = 6;
const LANGS = ['en', 'ja']; // the languages we have a catalogue for

/** Catalogue cards with the reprints of this card added, each under its printed number. */
export function withReprints(reading, candidates) {
  if (reading.lang !== 'en') return candidates;
  const reprints = REPRINTS.filter((c) => numberMatch(reading, c) === 'same' && nameMatch(reading.name, c.name));
  return [...reprints, ...candidates.filter((c) => !reprints.some((r) => r.id === c.id))];
}

// "Professor's Research (Professor Oak)", "Victini Prism Star" and "M Charizard-EX" as they are compared.
const nameKey = (name) =>
  fold(String(name).replace(/\([^)]*\)/g, ' ').replace(/prism star|◇/gi, ' prism '))
    .replace(/^m (?=.* ex$)/, 'mega ')
    .replace(/\blv ?x\b/, 'lvx')
    .replace(/\bdelta species\b/, 'delta');

/** 'same'; 'close' for a misread or a missing or extra word ("Charizard" for "Dark Charizard"); or null. */
export function nameMatch(read, real) {
  const a = nameKey(read);
  const b = nameKey(real);
  if (!a || !b) return null;
  if (a === b) return 'same';
  const [x, y] = [a.split(' '), b.split(' ')].sort((p, q) => p.length - q.length);
  if (x.join('').length >= 3 && x.every((w) => y.includes(w))) return 'close';
  const allowed = Math.floor(Math.max(a.length, b.length) / 4);
  return allowed && distance(a, b, allowed) <= allowed ? 'close' : null;
}

const lookAlikes = (n) => n.replace(/[oqd]/g, '0').replace(/[il]/g, '1').replace(/s/g, '5').replace(/b/g, '8').replace(/z/g, '2');

/** 'same'; 'close' for an easy misread (O for 0, a lost prefix); 'near' when one digit is wrong; or null. */
export function numberMatch(reading, card) {
  const a = normNumber(reading.number);
  const b = normNumber(card.number);
  if (!a || !b) return null;
  if (a === b) return 'same';
  if (normNumber(lookAlikes(a)) === normNumber(lookAlikes(b))) return 'close';
  if (/\d/.test(a) && a.replace(/\D/g, '') === b.replace(/\D/g, '')) return 'close';
  return a.length === b.length && a.length > 1 && distance(a, b, 1) === 1 ? 'near' : null;
}

/** Does the set printed on the card agree? 'same', 'differs' or null when nothing was read to tell. */
function setMatch(reading, card) {
  const total = reading.setTotal ? reading.setTotal === card.setTotal : null;
  const code = card.codeAgrees ?? null;
  if (total === false || code === false) return 'differs';
  return total || code ? 'same' : null;
}

/** How well the reader's guess at the set name fits: 1 exact, 0.5 partly ("Scarlet & Violet 151" for "151"), 0. */
function setNameMatch(guess, setName) {
  const a = fold(guess);
  const b = fold(setName);
  if (!a || !b) return 0;
  if (a === b) return 1;
  return ` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `) ? 0.5 : 0;
}

const POINTS = { name: { same: 4, close: 2 }, number: { same: 4, close: 2, near: 1 }, set: { same: 3, differs: -2 } };

function weigh(reading, candidates, preferred) {
  const rows = candidates
    .filter((card) => card.lang === reading.lang)
    .map((card) => ({
      card,
      // The catalogue search also knows Japanese cards' names in Japanese.
      name: card.agreed?.includes('name') ? 'same' : nameMatch(reading.name, card.name),
      number: numberMatch(reading, card),
      set: setMatch(reading, card),
    }));
  // Gallery and vault cards count their own subset ("TG05/TG30"), which some catalogues file under the main set's total.
  if (/^(TG|GG|SV|RC)\d/.test(reading.number) && !rows.some((r) => r.name && r.number === 'same' && r.set === 'same')) {
    for (const r of rows) if (r.card.codeAgrees !== false) r.set = null;
  }
  for (const r of rows) {
    r.preferred = preferred.includes(r.card.id);
    r.setName = setNameMatch(reading.setName, r.card.setName);
    r.score = (POINTS.name[r.name] || 0) + (POINTS.number[r.number] || 0) + (POINTS.set[r.set] || 0) + r.setName + (r.preferred ? 2 : 0);
  }
  return rows.sort((a, b) => b.score - a.score);
}

// A name in kana can't be compared with the catalogue's English ones.
const nameUnreadable = (reading) => !fold(reading.name) || isJapanese(reading.name);

/** Is there a real reason to think this could be the card in the photo? */
function plausible(reading, r) {
  if (r.preferred) return r.name || nameUnreadable(reading);
  if (r.name && r.number) return r.name === 'same' || r.number === 'same' || r.set === 'same';
  if (r.name === 'same' && r.set === 'same') return true;
  return r.number === 'same' && r.set === 'same' && (nameUnreadable(reading) || r.card.codeAgrees === true);
}

// Without a number, a name alone can mean dozens of cards: only offer a short list.
function shortList(rows) {
  const named = rows.filter((r) => r.name === 'same' && r.set !== 'differs');
  for (const test of [(r) => r.set === 'same', (r) => r.preferred, (r) => r.setName, () => true]) {
    const some = named.filter(test);
    if (some.length) return some.length <= MAX_MATCHES ? some : [];
  }
  return [];
}

/**
 * Which card is in the photo? `candidates` come from candidatesFor(); `preferred` are the ids on-device recognition suggested.
 *   sure   the first of `ranked` is the card
 *   check  one of `ranked` probably is; ask. reason: 'several' look the same in print, 'number' wasn't
 *          read, or the match is only 'partial'
 *   none   reason: 'not-a-card', 'unreadable', 'language', 'number' or 'no-match'
 */
export function decide(reading, candidates, { preferred = [] } = {}) {
  const none = (reason) => ({ status: 'none', reason, ranked: [] });
  if (!reading.isCard) return none('not-a-card');
  if (!LANGS.includes(reading.lang)) return none('language');

  const rows = weigh(reading, candidates, preferred);
  if (!reading.number) {
    const list = reading.name ? shortList(rows) : rows.filter((r) => r.preferred);
    const reason = reading.name ? 'number' : 'unreadable';
    return list.length ? { status: 'check', reason, ranked: list.map(ranked) } : none(reason);
  }

  const likely = rows.filter((r) => plausible(reading, r));
  if (!likely.length) return none('no-match');
  const [best] = likely;
  const result = (status, reason) => ({ status, reason, ranked: likely.filter((r) => best.score - r.score < 4).slice(0, MAX_MATCHES).map(ranked) });

  // With nothing to confirm a plain number, a misreading of it ("020" for "SWSH020", 214 for 215) can be another real card.
  const sameNumber = (r) => r.number === 'same' || (r.number && !best.set && /^\d+$/.test(reading.number));
  if (rows.some((r) => r !== best && r.name && r.set !== 'differs' && sameNumber(r))) return result('check', 'several');
  const agrees = best.name === 'same' && best.number === 'same' && best.set !== 'differs';
  // A slab or a stamp changes what a card is worth, and only its owner can say which.
  return agrees && reading.legible && !reading.graded && !reading.stamped ? result('sure', null) : result('check', 'partial');
}

const ranked = ({ card, score }) => ({ ...card, score });

/**
 * Key of the printing to suggest. A 1st Edition stamp is there to be read, but foil is easy to get
 * wrong in a photo, so it has no say when it would move the price.
 */
export function suggestedPrinting(variants, { finish, firstEdition, shadowless }) {
  const ordinary = variants.filter((v) => v.firstEdition !== true && !v.shadowless && !v.stamped);
  return suggestVariant(variants, { finish: needsChoice(ordinary) ? 'unknown' : finish, first_edition: firstEdition, shadowless });
}

async function candidates(services, reading, preferred) {
  if (!reading.isCard || !LANGS.includes(reading.lang)) return [];
  // All the cards of a name, not just the likeliest: look-alikes are what stop a wrong "sure".
  const [found, index] = await Promise.all([candidatesFor(services, reading, { limit: 400 }), loadIndex(services, reading.lang)]);
  const all = withReprints(reading, found);
  const missing = preferred.filter((id) => !all.some((c) => c.id === id)).map((id) => briefOf(index, id));
  return [...all, ...missing.filter(Boolean)];
}

/** What a reading means: { status, reason, matches: [Card] }, best match first. Throws if the catalogue can't be reached. */
export async function matchReading(services, reading, preferred = []) {
  const { status, reason, ranked: list } = decide(reading, await candidates(services, reading, preferred), { preferred });
  if (!list.length) return { status, reason, matches: [] };
  const cards = await getCards(services, list.map((c) => c.id), { quick: true });
  const matches = cards.map((card) => ({
    ...card,
    matchScore: list.find((c) => c.id === card.id).score,
    suggestedVariant: suggestedPrinting(card.prices.variants, reading),
  }));
  if (!matches.length) throw new Error(`no details for ${list[0].id}`);
  // If the best match has no details, the next one mustn't pass for it.
  return matches[0].id === list[0].id ? { status, reason, matches } : { status: 'check', reason: 'partial', matches };
}
