// Saved cards: from a catalogue card to a stored record (see shared/merge.js), and from that to
// the item a screen shows.
import { addCopies, addedBy, editRecord, mergeRecords, quantityOf, removeCopies, stableText } from '../../shared/merge.js';
import { defaultVariant, findVariant, needsChoice } from '../../shared/variants.js';
import { priceOf } from '../value/condition';

export const NOTE_MAX = 500;

export const setIdOf = (cardId) => (cardId?.includes('-') ? cardId.slice(0, cardId.lastIndexOf('-')) : null);

const gradeText = (grade) => (grade ? `${grade.company}${grade.value}` : 'raw');

function priceFields(v) {
  return {
    variant: v?.key ?? null,
    variantLabel: v?.label ?? '',
    finish: v?.finish ?? null,
    marketPrice: v?.price ?? null,
    previousPrice: null,
    priceSource: v?.source ?? null,
    priceBasis: v?.basis ?? null,
    priceEstimate: Boolean(v?.estimate),
    priceAsOf: v?.asOf ?? null,
  };
}

/** The fields of a new record for a Card or a Brief (which has no prices of its own). */
export function fieldsFromCard(card, variant, { condition = 'NM', grade = null, needsCheck = false, now }) {
  return {
    cardId: card.id,
    lang: card.lang || 'en',
    name: card.name,
    setId: card.set?.id ?? card.setId ?? null,
    setName: card.set?.name ?? card.setName ?? '',
    setTotal: card.set?.total ?? card.setTotal ?? null,
    number: card.number ?? '',
    rarity: card.rarity ?? null,
    image: card.imageSmall ?? card.image ?? null,
    condition,
    grade,
    manualPrice: null,
    gradedPrice: null, // what the owner says it's worth graded; counts only while it has a grade
    paid: null,
    note: '',
    addedAt: now,
    manual: false,
    needsCheck,
    removed: null,
    ...priceFields(variant),
  };
}

/** A card that isn't in the catalogue, with whatever is known about it. */
export function manualFields({ name, now, ...known }) {
  return { ...fieldsFromCard({ id: null, name }, null, { now }), variantLabel: 'Manual entry', manual: true, ...known };
}

/** Copies of the same printing in the same condition are one record. */
export const sameStack = (fields, card, variant, condition, grade) =>
  fields.cardId === card.id &&
  (fields.variant === (variant?.key ?? null) || Boolean(variant?.legacyKeys?.includes(fields.variant))) &&
  fields.condition === condition &&
  gradeText(fields.grade) === gradeText(grade);

/** The same everywhere, so the same card added on two phones is one record once they sync. */
const stackId = (f) => `${f.cardId}~${f.variant ?? 'none'}~${f.condition}~${gradeText(f.grade)}`;

export const isAlert = (record) => record.fields.kind === 'alert';

/** What to read before adding `fields`: every record it might stack on, and the two ids it might get. */
export function stackReads(records, fields, spareId) {
  const ids = [stackId(fields), spareId];
  for (const r of records.values()) if (r.fields.cardId === fields.cardId && !isAlert(r)) ids.push(r.id);
  return [...new Set(ids)].map((id) => ['records', id]);
}

const DETAILS = ['paid', 'manualPrice', 'gradedPrice', 'note'];
const detailsIn = (f) => DETAILS.filter((key) => f[key] != null && f[key] !== '');

/** Whether there's something in here that the owner typed. */
export const hasDetails = (f) => detailsIn(f).length > 0;

/**
 * Adds copies, onto an existing record when there is one. Returns that record's id.
 * `apart`: never onto copies that are already there, because these have details of their own.
 */
export function addToStack(tx, reads, { fields, variant, copies, device, spareId, now, apart = false }) {
  const card = { id: fields.cardId };
  const found = reads
    .filter(([store]) => store === 'records')
    .map(([, id]) => tx.get('records', id))
    .filter((r) => r && sameStack(r.fields, card, variant, fields.condition, fields.grade));
  const stack = (apart ? null : found.find((r) => quantityOf(r) > 0)) || found.find((r) => quantityOf(r) === 0);
  let record;
  if (stack && quantityOf(stack) > 0) {
    record = variant?.price == null ? stack : withPrice(stack, variant, now);
  } else if (stack) {
    record = { ...editRecord(stack, fields, hasDetails(fields) ? now : 0), priceAt: now };
  } else {
    const id = tx.get('records', stackId(fields)) ? spareId : stackId(fields);
    // Another device may have this card already, with a price or a note the owner typed. Only
    // what was typed here may look newer than that.
    const typed = detailsIn(fields).map((key) => [key, now]);
    record = { id, fields, updatedAt: 1, ...(typed.length ? { edited: Object.fromEntries(typed) } : {}), priceAt: now, counts: {} };
  }
  tx.put('records', record.id, addCopies(record, device, copies));
  return record.id;
}

/** Takes copies away. `removed` ({ at, copies }) lists the card under recently removed. */
export function dropCopies(record, device, copies, removed, now) {
  const next = removeCopies(record, device, copies);
  const note = quantityOf(next) === 0 ? removed : null;
  return editRecord(next, { removed: note }, now);
}

/** The record with a fresh price for its variant. Nothing else about it changes. */
export function withPrice(record, v, at) {
  const f = record.fields;
  const known = { variant: v.key, variantLabel: v.label, finish: v.finish ?? f.finish };
  // No price today: the last one stays, with its own date.
  const fields = v.price == null ? { ...f, ...known } : { ...f, ...priceFields(v), ...known };
  // Going from what copies sell for to what somebody is asking isn't a change in price.
  if (v.price != null && v.source === f.priceSource && (f.priceBasis ?? v.basis) === v.basis) {
    // "Previous" is the price before the latest day's, so checking twice a day doesn't lose it.
    fields.previousPrice = v.asOf && v.asOf === f.priceAsOf ? f.previousPrice ?? null : f.marketPrice ?? null;
  }
  return { ...record, fields, priceAt: at };
}

/** One record brought up to date from { variants }, or null if there's nothing to change. */
export function applyPrice(record, variants, at, now) {
  // A card saved while it had no prices at all has no variant yet.
  const v = record.fields.variant ? findVariant(variants, record.fields.variant) : defaultVariant(variants);
  // A time in the future can only come from a wrong clock, and mustn't freeze the price.
  const stale = at < record.priceAt && record.priceAt <= now;
  if (!v || stale) return null;
  const next = withPrice(record, v, Math.max(at, record.priceAt > now ? record.priceAt + 1 : 0));
  // We picked the printing, so the owner should say whether it's the right one.
  if (record.fields.variant || !needsChoice(variants)) return next;
  return editRecord(next, { needsCheck: true }, 0);
}

/** The same record without local bookkeeping or pictures stored on the device, as it is backed up. */
export function toWire({ id, fields, updatedAt, edited, priceAt, counts }) {
  const image = /^(data|blob|file|content):/.test(fields.image || '') ? null : fields.image;
  return { id, fields: image === fields.image ? fields : { ...fields, image }, updatedAt, ...(edited && { edited }), priceAt, counts };
}

/**
 * Whether a backup that has one needn't be sent the other. Every device can look up prices, so those alone aren't worth
 * sending: all of them change every day.
 */
export function sameBackup(a, b) {
  const text = (record) => {
    const { priceAt, fields: { marketPrice, previousPrice, priceSource, priceBasis, priceEstimate, priceAsOf, ...fields }, ...wire } = toWire(record);
    return stableText({ ...wire, fields });
  };
  return text(a) === text(b);
}

/** Merges a record from elsewhere into ours, keeping a picture that only exists on this device. */
export function mergeIn(local, remote) {
  if (!local) return remote;
  const merged = mergeRecords(toWire(local), remote);
  return merged.fields.image || !local.fields.image ? merged : { ...merged, fields: { ...merged.fields, image: local.fields.image } };
}

const stateOf = ({ condition, grade }) => `${condition}~${gradeText(grade)}`;

/** What to remember of a record as the backup has it, for moveNew(). */
export const baseOf = ({ fields: { condition, grade = null }, counts }) => ({ condition, grade, counts });

/**
 * A card was graded or marked as worn on one device while another, in sync with it until then, added copies. Those are
 * still in the old state: they become `spareId`. Returns [them, the rest], or null if that's not what happened.
 */
export function moveNew(ours, theirs, { device, spareId }) {
  const { base } = ours;
  const merged = mergeIn(ours, theirs);
  const [was, is, mine] = [base, merged.fields, ours.fields].map(stateOf);
  if (isAlert(ours) || is === was || (mine !== was && mine !== is)) return null;
  const here = mine === was; // it was our device that added copies
  let rest = merged;
  for (const d of here ? [device] : Object.keys(merged.counts).filter((x) => x !== device)) {
    const copies = Math.min(addedBy(merged, d) - addedBy(base, d), quantityOf({ counts: { [d]: merged.counts[d] ?? { n: 0, v: 0 } } }));
    if (copies > 0) rest = removeCopies(rest, d, copies);
  }
  const moved = quantityOf(merged) - quantityOf(rest);
  if (!moved) return null;
  const fields = here ? ours.fields : { ...ours.fields, condition: base.condition, grade: base.grade, paid: null, manualPrice: null, gradedPrice: null, note: '' };
  return [{ id: spareId, fields, updatedAt: 1, priceAt: ours.priceAt, counts: { [device]: { n: moved, v: moved } } }, rest];
}

/**
 * The same card, added on two devices that hadn't synced, has one id. If the owner has since graded it or marked it as
 * worn on the other one, that isn't true of the copies `device` added: they become `spareId`. `theirs` may include
 * ours already. Returns the records to have instead of `ours`, or null.
 */
export function moveApart(ours, theirs, { device, spareId }) {
  if (isAlert(ours) || Object.keys(ours.counts).some((d) => d !== device)) return null;
  if (stateOf(ours.fields) === stateOf(theirs.fields)) return null;
  const { [device]: _, ...others } = theirs.counts;
  if (!quantityOf(ours) || !quantityOf({ counts: others })) return null;
  return [{ ...ours, id: spareId }, removeCopies({ ...theirs, counts: { ...others, ...ours.counts } }, device, quantityOf(ours))];
}

export function toItem(record) {
  const { removed, ...f } = record.fields;
  const { price, estimate, basis } = priceOf(f);
  const own = basis === 'manual' || basis === 'graded'; // the owner's own figure
  return {
    ...f,
    id: record.id,
    quantity: quantityOf(record),
    price,
    // Worked out the same way as the price, so the two can be compared.
    previousPrice: own ? null : priceOf({ ...f, marketPrice: f.previousPrice }).price,
    priceSource: own ? 'manual' : f.priceSource ?? null,
    priceEstimate: estimate,
    priceAsOf: own ? null : f.priceAsOf ?? null,
    updatedAt: Math.max(record.updatedAt, ...Object.values(record.edited || {})),
  };
}
