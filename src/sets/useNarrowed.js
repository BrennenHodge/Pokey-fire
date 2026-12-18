import { useMemo } from 'react';
import { listPrice, usePriceLookup } from '../livePrices';
import { cardAt } from './find';
import { narrow, NO_FILTERS, sortCards, sortOf } from './filters';

/** Prices of more cards than this aren't looked up at once. */
export const MAX_PRICED = 1000;
const NONE = [];

/** The positions of the cards someone owns. `counts` is the Map from ownedCounts. */
export function useOwnedPositions(index, counts) {
  return useMemo(() => new Set(index ? [...counts.keys()].map((id) => index.ids.get(id)).filter((i) => i !== undefined) : NONE), [index, counts]);
}

/**
 * `positions`, filtered and sorted: { found, about, tooMany, loading, error, retry }. `about` is for filterGroups.
 * Prices are only looked up when something goes by them, or `wantPrices` is set; `tooMany` says there were too many
 * cards for that, so they aren't filtered or sorted by price.
 */
export function useNarrowed(index, positions, { filters = NO_FILTERS, sort, owned, wantPrices }) {
  const byPrice = filters.prices.length > 0 || Boolean(sortOf(sort).prices);
  const kept = useMemo(() => (index ? narrow(index, positions, { ...filters, prices: NONE }, { owned }) : NONE), [index, positions, filters, owned]);
  const looking = Boolean(byPrice || wantPrices);
  const tooMany = looking && kept.length > MAX_PRICED;
  // All of them if that's few enough, so the count next to each filter is right.
  const pool = !looking || tooMany ? NONE : positions.length <= MAX_PRICED ? positions : kept;
  const cards = useMemo(() => (index ? pool.map((i) => cardAt(index, i)) : NONE), [index, pool]);
  const { prices, loading, error, retry } = usePriceLookup(useMemo(() => cards.map((card) => card.id), [cards]));

  const about = useMemo(() => {
    const values = new Map();
    cards.forEach((card, at) => prices.has(card.id) && values.set(pool[at], listPrice(card, prices.get(card.id))?.value ?? null));
    return { owned, price: (i) => values.get(i) };
  }, [owned, prices, cards, pool]);
  // Not in the list below while nothing goes by price, so a price arriving doesn't make a new list.
  const priced = byPrice && !tooMany ? about : null;
  const found = useMemo(() => {
    if (!index) return NONE;
    const list = priced && filters.prices.length ? narrow(index, kept, { ...NO_FILTERS, prices: filters.prices }, priced) : kept;
    return sortOf(sort).prices && !priced ? list : sortCards(index, list, sort, priced ?? undefined);
  }, [index, kept, filters.prices, sort, priced]);

  return { found, about, tooMany, loading: byPrice && loading, error: byPrice ? error : null, retry };
}
