// Checks TCGdex's Cardmarket ids against Cardmarket's own product list. Some point at another card, and
// many old cards have none. The list gives a name and an expansion for each id but no card number; in most
// sets, though, the ids run in card order, which says which product each card is.
import { distance, fold } from '../shared/search.js';

const ENERGY = { G: 'grass', R: 'fire', W: 'water', L: 'lightning', P: 'psychic', F: 'fighting', D: 'darkness', M: 'metal', Y: 'fairy', C: 'colorless', N: 'dragon' };

// "Pikachu δ Delta Species", "Pikachu [Thunder Shock | Tail Whap]" and "Pikachu Lv.12" are all Pikachu.
function key(name) {
  const plain = name
    .replace(/\[([GRWLPFDMYCN])\](?=.*energy)/gi, (_, letter) => ` ${ENERGY[letter.toUpperCase()]} `)
    .replace(/♂|\[M\]/g, ' male ')
    .replace(/♀|\[F\]/g, ' female ')
    .replace(/\[[^\]]*\]|\([^)]*\)|\bLv\.?\s?\d+\b|\bdelta species\b/gi, ' ')
    .replace(/\bgold star\b|★|☆/gi, ' star ')
    .replace(/\bcall energy\b/gi, 'call energy')
    .replace(/^basic (?=.*energy)/i, '');
  return fold(plain.replace(/α/g, ' alpha ').replace(/β/g, ' beta ').replace(/γ/g, ' gamma ').replace(/δ/g, ' ')).replace(/ /g, '');
}

export function sameName(ours, theirs) {
  const [x, y] = [key(ours), key(theirs)];
  if (x === y || (Math.min(x.length, y.length) > 5 && distance(x, y, 2) <= 2)) return true;
  // Diamond & Pearl's "Infernape LV.X" is "Infernape" to TCGdex, and Cardmarket names the
  // professor in "Professor’s Research" and "Boss’s Orders".
  if (y.replace(/(lvx|gl|fb|g|c|4)$/, '') === x || x.replace(/(lvx|gl|fb|g|c|4)$/, '') === y) return true;
  return theirs.includes(' - ') && theirs.split(' - ').some((part) => key(part) === x);
}

const most = (votes) => [...votes].sort((a, b) => b[1] - a[1])[0] || [null, 0];
const vote = (votes, k) => votes.set(k, (votes.get(k) || 0) + 1);

/**
 * Where the ids of some cards run in card order, the id each should have: a Map of card to id. A set's
 * plain numbers and its H or SL numbers are each in their own order.
 */
function inOrder(cards, byId, byName) {
  const linked = new Map();
  for (const card of cards) {
    const products = card.list.map((p) => byId.get(p.cardmarket)).filter((p) => p && sameName(card.name, p.name));
    for (const expansion of new Set(products.map((p) => p.idExpansion))) vote(linked, expansion);
  }
  const [home, count] = most(linked);
  const numbered = cards.map((card) => ({ card, n: Number(card.number.match(/^[A-Za-z]*(\d+)$/)?.[1]) })).filter((x) => x.n);
  const orders = new Map();
  for (const { card, n } of numbered) {
    for (const p of byName(card.name)) if (p.idExpansion === home || count < cards.length * 0.4) vote(orders, `${p.idExpansion} ${p.idProduct - n}`);
  }
  if (cards.length < 8 || !orders.size) return [];
  const [expansion, offset] = most(orders)[0].split(' ').map(Number);
  const own = numbered.map(({ card, n }) => [card, byId.get(n + offset)]).filter(([card, p]) => p?.idExpansion === expansion && sameName(card.name, p.name));
  return own.length > cards.length * 0.85 ? own.map(([card, p]) => [card, p.idProduct]) : [];
}

/**
 * Puts right the `cardmarket` ids of the printings in `sets`, a list of lists of cards: { id, name, number, list }.
 * An id that may be another card's is dropped. Returns what changed, for the log.
 */
export function checkCardmarket(sets, products) {
  const byId = new Map(products.map((p) => [p.idProduct, p]));
  const byKey = Map.groupBy(products, (p) => key(p.name));
  const byName = (name) => byKey.get(key(name)) || [];
  const series = sets.flatMap((cards) => [...Map.groupBy(cards, (c) => c.number.replace(/\d.*$/, '')).values()]);
  const own = series.flatMap((cards) => inOrder(cards, byId, byName));
  const ownerOf = new Map([...Map.groupBy(own, ([, id]) => id)].filter(([, list]) => list.length === 1).map(([id, [[card]]]) => [id, card]));
  const stats = { wrongName: [], moved: [], shared: [] };

  for (const card of sets.flat()) {
    for (const p of card.list) {
      const product = byId.get(p.cardmarket);
      if (!p.cardmarket || (product && sameName(card.name, product.name))) continue;
      stats.wrongName.push(`${card.id} ${card.name} / ${product?.name ?? p.cardmarket}`);
      p.cardmarket = null;
    }
  }
  for (const [id, card] of ownerOf) {
    const main = card.list.find((p) => p.main) || card.list.find((p) => p.product && !p.name);
    if (!main || card.list.some((p) => p.cardmarket === id)) continue;
    stats.moved.push(`${card.id} ${card.name}: ${main.cardmarket ?? 'none'} -> ${id}`);
    main.cardmarket = id;
  }
  const claims = new Map();
  for (const card of sets.flat()) for (const p of card.list) if (p.cardmarket) claims.set(p.cardmarket, (claims.get(p.cardmarket) || new Set()).add(card));
  for (const [id, cards] of claims) {
    const owner = ownerOf.get(id);
    if (owner ? cards.size === 1 && cards.has(owner) : cards.size === 1) continue;
    stats.shared.push(`${id} ${byId.get(id).name}: ${[...cards].map((c) => c.id).join(', ')} -> ${owner?.id ?? 'nobody'}`);
    for (const card of cards) for (const p of card.list) if (card !== owner && p.cardmarket === id) p.cardmarket = null;
  }
  return stats;
}
