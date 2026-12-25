/** The cards found in a photo, without what's probably not a card: this device knows none like it, though it does know others there. */
export function worthTaking(cards, lang) {
  const known = lang === 'en' ? cards.filter((card) => card.status !== 'none') : cards;
  return known.length ? known : cards;
}
