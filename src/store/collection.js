// Adding, changing and removing saved cards. Every change is one transaction that starts from what
// is stored at that moment, so two tabs can't overwrite each other. Every undo adds or removes
// exactly the copies that were moved, so it can't undo anything else.
import { addCopies, editRecord, quantityOf, removeCopies } from '../../shared/merge.js';
import { findVariant } from '../../shared/variants.js';
import { CONDITIONS } from '../value/condition';
import { fireAlert } from './alerts';
import { StoreError } from './engine';
import { addToStack, applyPrice, dropCopies, fieldsFromCard, hasDetails, isAlert, NOTE_MAX, sameBackup, sameStack, stackReads, toItem } from './records';
import { randomId } from './random';

const DEVICE = ['meta', 'device'];
const deviceOf = (tx) => tx.get(...DEVICE).value;

const price = (x) => (x != null && x !== '' && Number(x) >= 0 ? Number(x) : null);

const EDITABLE = {
  condition: (x) => (CONDITIONS.some((c) => c.key === x) ? x : 'NM'),
  grade: (x) => (x?.company && x?.value ? { company: String(x.company), value: String(x.value) } : null),
  paid: price,
  manualPrice: price,
  gradedPrice: price,
  note: (x) => String(x ?? '').slice(0, NOTE_MAX),
  needsCheck: Boolean,
};

const copiesOf = (n) => Math.min(9999, Math.max(0, Math.floor(Number(n) || 0)));

export function createCollection({ engine, now, onFirstCard }) {
  const records = () => engine.map('records');
  const owned = () => [...records().values()].some((r) => !isAlert(r) && quantityOf(r) > 0);

  function existing(tx, id) {
    const record = tx.get('records', id);
    if (!record) throw new StoreError('That card isn’t in your collection any more.', 'gone');
    return record;
  }

  /** Changes the number of copies by `changes` ([id, +n or -n]), for undo. */
  const shift = (changes) =>
    engine.mutate([DEVICE, ...changes.map(([id]) => ['records', id])], (tx) => {
      for (const [id, n] of changes) {
        const record = existing(tx, id);
        if (n > 0) tx.put('records', id, addCopies(record, deviceOf(tx), n));
        if (n < 0) tx.put('records', id, removeCopies(record, deviceOf(tx), -n));
      }
    });

  async function addCard(card, variantKey, { quantity = 1, condition = 'NM', grade = null, needsCheck = false } = {}) {
    const at = now();
    const spareId = randomId(16);
    const variant = findVariant(card.prices?.variants, variantKey);
    const fields = fieldsFromCard(card, variant, { condition, grade: EDITABLE.grade(grade), needsCheck, now: at });
    const copies = Math.max(1, copiesOf(quantity));
    const reads = [DEVICE, ...stackReads(records(), fields, spareId)];
    const first = !owned();
    const itemId = await engine.mutate(reads, (tx) => addToStack(tx, reads, { fields, variant, copies, device: deviceOf(tx), spareId, now: at }));
    if (first) onFirstCard();
    return { itemId, item: toItem(records().get(itemId)), undo: () => shift([[itemId, -copies]]) };
  }

  /** Moves every copy of one record to another printing or card. */
  async function replaceCard(id, card, variantKey) {
    const at = now();
    const spareId = randomId(16);
    const variant = findVariant(card.prices?.variants, variantKey);
    const before = records().get(id);
    if (!before) throw new StoreError('That card isn’t in your collection any more.', 'gone');
    const { condition, grade, paid, note, manualPrice, gradedPrice, addedAt } = before.fields;
    const fields = { ...fieldsFromCard(card, variant, { condition, grade, now: at }), paid, note, manualPrice, gradedPrice, addedAt };
    const stack = stackReads(records(), fields, spareId);
    const { itemId, copies } = await engine.mutate([DEVICE, ['records', id], ...stack], (tx) => {
      const source = existing(tx, id);
      if (sameStack(source.fields, card, variant, condition, grade)) {
        tx.put('records', id, editRecord(source, { needsCheck: false }, at));
        return { itemId: id, copies: 0 };
      }
      const moving = quantityOf(source);
      const others = stack.filter(([, key]) => key !== id);
      const target = addToStack(tx, others, { fields, variant, copies: moving, device: deviceOf(tx), spareId, now: at, apart: hasDetails(fields) });
      tx.put('records', id, dropCopies(source, deviceOf(tx), moving, null, at));
      return { itemId: target, copies: moving };
    });
    return { itemId, undo: async () => void (copies && (await shift([[itemId, -copies], [id, copies]]))) };
  }

  /** Sets fields on several records: `changes` is [[id, fields]]. Resolves to the same for putting them back. */
  async function setFields(changes) {
    if (!changes.length) return [];
    const at = now();
    return engine.mutate(changes.map(([id]) => ['records', id]), (tx) =>
      changes.map(([id, fields]) => {
        const record = existing(tx, id);
        tx.put('records', id, editRecord(record, fields, at));
        return [id, Object.fromEntries(Object.keys(fields).map((key) => [key, record.fields[key]]))];
      }),
    );
  }

  async function updateItems(ids, patch) {
    const clean = Object.fromEntries(Object.entries(patch).filter(([key]) => EDITABLE[key]).map(([key, value]) => [key, EDITABLE[key](value)]));
    const before = await setFields(ids.map((id) => [id, clean]));
    return { undo: () => setFields(before) };
  }

  async function setQuantities(ids, wanted) {
    const at = now();
    const changes = await engine.mutate([DEVICE, ...ids.map((id) => ['records', id])], (tx) =>
      ids.map((id) => {
        const record = existing(tx, id);
        const have = quantityOf(record);
        if (wanted > have) tx.put('records', id, addCopies(record, deviceOf(tx), wanted - have));
        if (wanted < have) tx.put('records', id, dropCopies(record, deviceOf(tx), have - wanted, { at, copies: have }, at));
        return [id, have - wanted];
      }),
    );
    return { undo: () => shift(changes) };
  }

  async function applyPrices(pricesById, { at = now() } = {}) {
    const time = typeof at === 'number' ? at : new Date(at).getTime();
    const ids = [...records().values()].filter((r) => pricesById[r.fields.cardId]).map((r) => r.id);
    if (!ids.length) return { updated: 0 };
    return engine.mutate(ids.map((id) => ['records', id]), (tx) => {
      let updated = 0;
      for (const id of ids) {
        const record = tx.get('records', id);
        const variants = record && pricesById[record.fields.cardId]?.variants;
        if (!variants) continue;
        if (isAlert(record)) {
          const fired = fireAlert(record, pricesById, time, now());
          if (fired) tx.put('records', id, fired);
          continue;
        }
        const next = applyPrice(record, variants, time, now());
        if (!next) continue;
        tx.put('records', id, next);
        if (record.synced === record.rev && sameBackup(record, next)) tx.mark('records', id, true);
        updated++;
      }
      return { updated };
    });
  }

  return {
    addCard,
    updateItem: (id, patch) => updateItems([id], patch),
    updateItems,
    replaceCard,
    changeVariant: replaceCard,
    // Something that isn't a number (a half-typed field) must not count as zero.
    setQuantity: async (id, n) => (Number.isFinite(parseFloat(n)) ? setQuantities([id], copiesOf(n)) : { undo: async () => {} }),
    removeItem: (id) => setQuantities([id], 0),
    removeItems: (ids) => setQuantities(ids, 0),
    clearAll: () => setQuantities([...records().values()].filter((r) => !isAlert(r) && quantityOf(r) > 0).map((r) => r.id), 0),
    async restoreRemoved(id) {
      await engine.mutate([DEVICE, ['records', id]], (tx) => {
        const record = existing(tx, id);
        const { removed } = record.fields;
        // Counted under the removal rather than the device, so restoring it on two phones counts once.
        if (quantityOf(record) === 0) tx.put('records', id, addCopies(record, removed ? `r${removed.at.toString(36)}` : deviceOf(tx), removed?.copies || 1));
      });
    },
    applyPrices,
  };
}
