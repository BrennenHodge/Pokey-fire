// Price alerts: tell the owner once when a card crosses their target.
import { findVariant } from '../../shared/variants.js';
import { price } from './money';

const isAsking = (basis) => basis === 'low' || basis === 'mid';

export const alertHit = (alert, now) => (alert.direction === 'above' ? now >= alert.target : now <= alert.target);

/**
 * The alerts that have just been met, as copies with firedAt and firedPrice set.
 * `pricesById` is the server's { [cardId]: { variants } }. A card with no price never fires, and
 * an alert fires once. Nor does what a seller is asking set one off, unless that was all there was to go by when it was set.
 */
export function evaluateAlerts(alerts, pricesById, { at = new Date().toISOString() } = {}) {
  const fired = [];
  for (const alert of alerts) {
    if (alert.firedAt) continue;
    const variant = findVariant(pricesById[alert.cardId]?.variants || [], alert.variant);
    if (isAsking(variant?.basis) && !isAsking(alert.basis)) continue;
    const now = price(variant?.price);
    if (now != null && alertHit(alert, now)) fired.push({ ...alert, firedAt: at, firedPrice: now });
  }
  return fired;
}
