// Price alerts. They are stored as records so they sync like cards do; an alert that was deleted
// is a record with no copies.
import { addCopies, editRecord, quantityOf, removeCopies } from '../../shared/merge.js';
import { evaluateAlerts } from '../value/alerts';
import { isAlert } from './records';
import { randomId } from './random';

const DEVICE = ['meta', 'device'];

/** The alert's record with firedAt set, if these prices set it off. */
export function fireAlert(record, pricesById, at, now) {
  if (quantityOf(record) === 0) return null;
  const [fired] = evaluateAlerts([record.fields], pricesById, { at: new Date(at).toISOString() });
  return fired ? editRecord(record, fired, now) : null;
}

export const toAlerts = (records) =>
  [...records.values()]
    .filter((r) => isAlert(r) && quantityOf(r) > 0)
    .map(({ id, fields: { kind, ...alert } }) => ({ id, ...alert }))
    .sort((a, b) => b.addedAt - a.addedAt);

export function createAlerts({ engine, now }) {
  const edit = (id, change) =>
    engine.mutate([DEVICE, ['records', id]], (tx) => {
      const record = tx.get('records', id);
      if (record) tx.put('records', id, change(record, tx.get(...DEVICE).value));
    });
  return {
    async add({ cardId, variant, basis, name, image, direction, target }) {
      const at = now();
      const id = `alert-${randomId(16)}`;
      const fields = { kind: 'alert', cardId, variant: variant ?? null, basis: basis ?? null, name, image: image ?? null, direction: direction === 'below' ? 'below' : 'above', target: Number(target), addedAt: at, firedAt: null, seenAt: null };
      await engine.mutate([DEVICE, ['records', id]], (tx) => tx.put('records', id, addCopies({ id, fields, updatedAt: at, priceAt: at, counts: {} }, tx.get(...DEVICE).value, 1)));
      return id;
    },
    remove: (id) => edit(id, (record, device) => removeCopies(record, device, quantityOf(record))),
    markSeen: (id) => edit(id, (record) => editRecord(record, { seenAt: new Date(now()).toISOString() }, now())),
  };
}
