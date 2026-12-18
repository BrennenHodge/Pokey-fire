// What the tray shows: the session's entries, joined with the cards they became in the collection.
import { findVariant } from '../../shared/variants.js';

/** [{ ...entry, item, name, image, price, estimate, label (its printing) }], leaving out cards removed from the collection since. */
export function trayOf(entries, items) {
  if (!entries.length) return [];
  const byId = new Map(items.map((item) => [item.id, item]));
  const left = new Map(); // copies not shown yet, of items with several entries
  return entries.flatMap((entry) => {
    const { status, card } = entry;
    if (status === 'looked') {
      const variant = findVariant(card.prices?.variants, entry.variant);
      return [{ ...entry, item: null, name: card.name, image: card.imageSmall ?? card.image, price: variant?.price ?? null, estimate: Boolean(variant?.estimate), label: variant?.label }];
    }
    if (status !== 'saved') return [{ ...entry, item: null, name: card?.name ?? null, price: null }];
    const item = byId.get(entry.itemId);
    const copies = Math.min(entry.copies, left.get(entry.itemId) ?? item?.quantity ?? 0);
    if (!copies) return [];
    left.set(item.id, (left.get(item.id) ?? item.quantity) - copies);
    return [{ ...entry, item, name: item.name, image: item.image, price: item.price, estimate: Boolean(item.priceEstimate), label: item.variantLabel, copies }];
  });
}

/** { cards (added), looked (only looked up), total (of both), unpriced } */
export function trayTotals(tray) {
  const totals = { cards: 0, looked: 0, total: 0, unpriced: 0 };
  for (const { status, copies, price } of tray) {
    if (status !== 'saved' && status !== 'looked') continue;
    totals[status === 'saved' ? 'cards' : 'looked'] += copies;
    totals.total += (price ?? 0) * copies;
    if (price == null) totals.unpriced += copies;
  }
  return totals;
}

/** "3 cards", "3 cards, 1 not added" */
export function countText({ cards, looked }) {
  const all = cards + looked;
  if (!all) return 'Nothing yet';
  const count = all === 1 ? '1 card' : `${all.toLocaleString('en-US')} cards`;
  return looked ? `${count}, ${looked === all ? '' : `${looked.toLocaleString('en-US')} `}not added` : count;
}

/** Photos in the queue, leaving out those being read right now. */
export function queueOf(queue, entries) {
  const busy = new Set(entries.filter((e) => e.status === 'working').map((e) => e.queueId));
  return queue.filter((q) => !busy.has(q.id));
}

/** Photos waiting to be identified, and those the owner has to look at. */
export const queueCounts = (queue) => ({
  waiting: queue.filter((q) => q.status === 'waiting').length,
  look: queue.filter((q) => q.status === 'check' || q.status === 'none').length,
});

const LANGUAGES = { ko: 'Korean', zh: 'Chinese', fr: 'French', de: 'German', es: 'Spanish', it: 'Italian', pt: 'Portuguese', th: 'Thai', id: 'Indonesian' };

/** What to say about a card in a language we have no prices for; null about any other. */
export function foreignText({ status, reason, reading }) {
  if (status !== 'none' || reason !== 'language' || !reading?.lang) return null;
  const language = LANGUAGES[reading.lang];
  return language ? `This looks like a ${language} card` : 'This isn’t an English or Japanese card';
}

const clock = (date) => date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** Why photos are waiting, and for how long. */
export function waitingText({ limit, online, now = Date.now() }) {
  if (!online) return 'You’re offline. Photos are saved until you’re back.';
  if (limit && limit.until > now) {
    if (limit.code === 'off') return 'Scanning is off right now. Your photos are saved.';
    if (limit.code === 'too-fast') return 'That’s a lot of cards at once. Carrying on in a minute.';
    const at = new Date(limit.until);
    const when = at.toDateString() === new Date(now).toDateString() ? `at ${clock(at)}` : `tomorrow at ${clock(at)}`;
    return limit.code === 'device-limit' ? `That’s all of today’s scans. More ${when}.` : `Scanning is taking a break. Back ${when}.`;
  }
  return 'Can’t reach Poke Fire right now. Trying again soon.';
}
