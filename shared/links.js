// Links to marketplaces. `affiliate` is a template from /api/config such as
// "https://partner.example/c/1/2?u={url}" ({url} is replaced by the encoded address), or null for a plain link.

const withAffiliate = (url, affiliate) => (url && affiliate?.includes('{url}') ? affiliate.replace('{url}', encodeURIComponent(url)) : url);

/** The TCGplayer page a variant's price comes from; null for printings TCGplayer doesn't list. */
export function tcgplayerUrl(variant, affiliate = null) {
  const url = variant?.url || (variant?.productId ? `https://www.tcgplayer.com/product/${variant.productId}` : null);
  return withAffiliate(url, affiliate);
}

// What a seller would put in a listing title; the plain finish of a card is rarely mentioned.
function listingTitle(card, variant, grade) {
  const total = card.set?.total ?? card.setTotal;
  const number = card.number && total && /^\d+$/.test(card.number) ? `${card.number}/${total}` : card.number;
  const label = variant && (variant.stamped || variant.shadowless || variant.firstEdition === true || variant.finish === 'reverse-holofoil') ? variant.label : null;
  return [card.name, number, card.set?.name ?? card.setName, label, card.lang === 'ja' ? 'Japanese' : null, grade ? `${grade.company} ${grade.value}` : null]
    .filter(Boolean)
    .join(' ');
}

/** Recently sold eBay listings for a card, optionally for one printing and grade ({company, value}). */
export function ebaySoldUrl(card, variant = null, grade = null, affiliate = null) {
  const params = new URLSearchParams({ _nkw: listingTitle(card, variant, grade), _sacat: '183454', LH_Sold: '1', LH_Complete: '1' });
  return withAffiliate(`https://www.ebay.com/sch/i.html?${params}`, affiliate);
}

/** The card on Cardmarket: the printing's own page when it is known, otherwise a search. */
export function cardmarketUrl(card, variant = null, affiliate = null) {
  const url = variant?.cardmarket?.url || `https://www.cardmarket.com/en/Pokemon/Products/Search?${new URLSearchParams({ searchString: card.name })}`;
  return withAffiliate(url, affiliate);
}
