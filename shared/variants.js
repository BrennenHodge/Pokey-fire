// Choosing between a card's printings (normal, reverse holo, 1st Edition, stamped...). Used by the app
// and by the server's scan matching.

const priced = (v) => v.price != null;
const cheapest = (list) => list.reduce((best, v) => (best && best.price <= v.price ? best : v), null);

/** The variant a saved key means, including keys saved by older versions of the app; null if it's gone. */
export function findVariant(variants, key) {
  if (!key || !variants) return null;
  return variants.find((v) => v.key === key) || variants.find((v) => v.legacyKeys?.includes(key)) || null;
}

/**
 * The variant to show before the owner has chosen: the suggested one if it has a price, otherwise the
 * cheapest ordinary printing, going by what copies sell for where we know. Guessing low is the safe
 * mistake, so a 1st Edition is only the default when there is nothing else, or when its copies sell for
 * less than others are asking for an ordinary one. Null when there is nothing to show.
 */
export function defaultVariant(variants, suggestedKey) {
  const suggested = findVariant(variants, suggestedKey);
  if (suggested && priced(suggested)) return suggested;
  const all = variants || [];
  const sold = (v) => v.basis === 'market' || !v.estimate;
  const unlimited = all.filter((v) => v.firstEdition === false);
  const ordinary = unlimited.filter((v) => !v.stamped && !v.shadowless);
  const asking = ordinary.some(priced) ? [...ordinary, ...all.filter((v) => v.firstEdition === true && !v.stamped && sold(v))] : [];
  for (const group of [ordinary.filter(sold), asking, unlimited, unlimited.length ? [] : all]) {
    const best = cheapest(group.filter(priced));
    if (best) return best;
  }
  return ordinary[0] || unlimited[0] || all[0] || null;
}

/**
 * True when the printings' prices differ enough that the owner should say which one they have, or the usual one has none.
 */
export function needsChoice(variants) {
  const prices = (variants || []).filter(priced).map((v) => v.price);
  if (prices.length && !priced(defaultVariant(variants))) return true;
  if (prices.length < 2) return false;
  const low = Math.min(...prices);
  const spread = Math.max(...prices) - low;
  return spread > 0.5 && spread > low * 0.15;
}

/**
 * Key of the variant that best fits what was read off a photo:
 * { finish: 'normal'|'holofoil'|'reverse-holofoil'|'unknown', first_edition, shadowless }.
 */
export function suggestVariant(variants, reading) {
  let best = null;
  let bestScore = -Infinity;
  for (const v of variants || []) {
    let score = 0;
    if (reading.finish && reading.finish !== 'unknown') score += v.finish === reading.finish ? 2 : -1;
    if (reading.first_edition) score += v.firstEdition === true ? 3 : v.firstEdition === 'mixed' ? 2 : -3;
    else {
      if (v.firstEdition === true) score -= 3;
      // Every 1st Edition Base Set card is shadowless, so only check shadowless otherwise.
      score += v.shadowless === Boolean(reading.shadowless) ? 1 : -2;
    }
    if (v.stamped) score -= 2;
    if (priced(v)) score += 1;
    if (v.source === 'tcgplayer') score += 0.25;
    // On a tie, the cheaper printing.
    if (score > bestScore || (score === bestScore && priced(v) && v.price < (best.price ?? Infinity))) [best, bestScore] = [v, score];
  }
  return best?.key ?? null;
}
