// Saving the collection to a file and bringing one back in.
import { addCopies, mergeRecords, quantityOf } from '../../shared/merge.js';
import { fold, normNumber } from '../../shared/search.js';
import { defaultVariant, findVariant, needsChoice, suggestVariant } from '../../shared/variants.js';
import { formatCsv } from './csv';
import { addToStack, fieldsFromCard, isAlert, manualFields, mergeIn, moveApart, NOTE_MAX, stackReads } from './records';
import { randomId } from './random';

const DEVICE = ['meta', 'device'];
const CHUNK = 100; // rows looked up and saved together
const AT_ONCE = 4; // searches running together
const MAX_WAIT_MS = 60_000;

const CSV_COLUMNS = ['name', 'set', 'number', 'variant', 'condition', 'grade', 'quantity', 'price', 'paid', 'date', 'cardId', 'language'];

const LANGUAGES = { en: 'English', ja: 'Japanese', other: 'Other' };

export function toCsv(items) {
  const rows = items.map((i) => [i.name, i.setName, i.number, i.variantLabel, i.condition, i.grade ? `${i.grade.company} ${i.grade.value}` : '', i.quantity, i.price ?? '', i.paid ?? '', i.addedAt ? new Date(i.addedAt).toISOString().slice(0, 10) : '', i.cardId, LANGUAGES[i.lang] ?? '']);
  return formatCsv([CSV_COLUMNS, ...rows]);
}

export function toJson({ records, history, now }) {
  const owned = [...records.values()].filter((r) => quantityOf(r) > 0).map(({ rev, synced, base, ...record }) => record);
  return JSON.stringify({ app: 'pokey-fire', version: 1, exportedAt: new Date(now).toISOString(), records: owned, history }, null, 1);
}

// --- Finding the card a row means ---

/** "Charizard ex - 199/165 (Full Art)" -> "Charizard ex" */
const plainName = (name) => name.replace(/ - [A-Z]*\d+[a-z]?(\/.*)?$/i, '').replace(/\s*[([].*?[)\]]/g, '').trim();

// TCGplayer writes "SWSH07: Evolving Skies".
const plainSet = (set) => fold(set.replace(/^[^:]{1,20}:\s*/, ''));

function setScore(brief, row) {
  const [theirs, ours] = [plainSet(row.set), fold(brief.setName)];
  if (row.setCode && fold(row.setCode) === fold(brief.setId)) return 4;
  if (theirs && theirs === ours) return 4;
  // "151" and "Scarlet & Violet 151"; a set number that agrees backs it up.
  const part = theirs.length > 2 && ours.length > 2 && (theirs.includes(ours) || ours.includes(theirs));
  return (part ? 2 : 0) + (row.total && row.total === brief.setTotal ? 1 : 0);
}

function sameName(brief, row) {
  const [a, b] = [fold(brief.name), fold(plainName(row.name))];
  return row.lang === 'ja' || a === b || a.startsWith(`${b} `) || b.startsWith(`${a} `);
}

/** The result a row means, as { card, sure }, or null when that isn't clear. */
export function pickMatch(row, results) {
  const exact = row.cardId && results.find((c) => c.id === row.cardId);
  if (exact) return { card: exact, sure: true };
  const fits = results.filter((c) => sameName(c, row) && (!row.number || normNumber(c.number) === normNumber(row.number)));
  const scored = fits.map((card) => ({ card, score: setScore(card, row) }));
  const top = Math.max(...scored.map((s) => s.score));
  const best = scored.filter((s) => s.score === top);
  if (best.length !== 1) return null;
  if (top > 0) return { card: best[0].card, sure: true };
  // Nothing about the set agrees. Only a number makes this more than a guess.
  return row.number ? { card: best[0].card, sure: false } : null;
}

function pickVariant(variants, row) {
  const text = fold(row.variant);
  const own = variants.filter((v) => row.productId && v.productId === row.productId);
  const pool = own.length ? own : variants;
  const named = findVariant(pool, row.variant) || pool.find((v) => fold(v.label) === text);
  if (named || !text) return named || defaultVariant(pool) || pool[0] || null;
  const finish = /reverse/.test(text) ? 'reverse-holofoil' : /holo|foil/.test(text) && !/non/.test(text) ? 'holofoil' : /normal|non/.test(text) ? 'normal' : 'unknown';
  return findVariant(pool, suggestVariant(pool, { finish, first_edition: /1st|first/.test(text), shadowless: /shadowless/.test(text) }));
}

async function inParallel(list, task) {
  const results = [];
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const i = next++;
      results[i] = await task(list[i]);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return results;
}

export function createTransfer({ engine, api, now, wait, onAdded }) {
  const deviceOf = (tx) => tx.get(...DEVICE).value;

  /** Runs a request, waiting as told when the server asks us to slow down. */
  async function patiently(request) {
    for (let tries = 0; ; tries++) {
      try {
        return await request();
      } catch (err) {
        if (err.status !== 429 || tries === 3) throw err;
        await wait(Math.min(MAX_WAIT_MS, (err.retryAfter || 10) * 1000));
      }
    }
  }

  async function findCard(row) {
    if (row.lang === 'other') return { reason: 'Only English and Japanese cards are in the catalogue.' };
    // Our own file says exactly which card it is. (Someone else's "card id" may mean something different.)
    if (row.cardId) {
      const card = await patiently(() => api.card(row.cardId)).catch((err) => {
        if (err.status === 404 || err.status === 400) return null;
        throw err;
      });
      if (card && sameName(card, row)) return { card, sure: true };
    }
    const query = [plainName(row.name), row.number && `#${row.number}`, plainSet(row.set)].filter(Boolean).join(' ');
    const { results } = await patiently(() => api.search(query, { lang: row.lang }));
    const match = pickMatch(row, results);
    if (match) return match;
    return { reason: results.length ? 'More than one card could be this one.' : 'We couldn’t find this card.' };
  }

  function saveRows(matched, missed) {
    const at = now();
    const plans = matched.map(({ row, card, sure, variants }) => {
      const variant = variants.length ? pickVariant(variants, row) : null;
      const unclear = !sure || (!row.variant && !row.productId && needsChoice(variants));
      const fields = {
        ...fieldsFromCard(card, variant, { condition: row.condition, grade: row.grade, needsCheck: unclear, now: row.date ?? at }),
        manualPrice: row.ownPrice,
        paid: row.paid,
        note: row.note.slice(0, NOTE_MAX),
      };
      const spareId = randomId(16);
      return { fields, variant, copies: row.quantity, spareId, reads: stackReads(engine.map('records'), fields, spareId) };
    });
    const manual = missed.map((row) => ({
      id: randomId(16),
      copies: row.quantity,
      fields: manualFields({
        name: row.name, now: row.date ?? at, lang: row.lang, setName: row.set, setTotal: row.total, number: row.number, variantLabel: row.variant || 'Manual entry',
        condition: row.condition, grade: row.grade, manualPrice: row.ownPrice ?? row.price, paid: row.paid, note: row.note.slice(0, NOTE_MAX),
      }),
    }));
    return engine.mutate([DEVICE, ...plans.flatMap((p) => p.reads), ...manual.map(({ id }) => ['records', id])], (tx) => {
      for (const plan of plans) addToStack(tx, plan.reads, { ...plan, device: deviceOf(tx), now: at });
      for (const { id, fields, copies } of manual) tx.put('records', id, addCopies({ id, fields, updatedAt: at, priceAt: at, counts: {} }, deviceOf(tx), copies));
    });
  }

  async function applyRows(rows, onProgress) {
    const unmatched = [];
    let added = 0;
    let down = null; // set once the server can't be reached, so the rest isn't tried one by one
    for (let i = 0; i < rows.length; i += CHUNK) {
      const chunk = rows.slice(i, i + CHUNK);
      const found = await inParallel(chunk, async (row) => {
        if (down) return { row, error: down };
        try {
          return { row, ...(await findCard(row)) };
        } catch (err) {
          if (!err.status) down = err;
          return { row, error: err };
        }
      });
      let matched = found.filter((f) => f.card);
      if (matched.length) {
        try {
          const { prices } = await patiently(() => api.prices([...new Set(matched.map((f) => f.card.id))]));
          matched = matched.map((f) => ({ ...f, variants: prices[f.card.id]?.variants || [] }));
        } catch (err) {
          if (!err.status) down = err;
          for (const f of matched) f.error = err;
          matched = [];
        }
      }
      // A row that was looked up and not found is kept as a card of its own. One that couldn't be
      // looked up isn't, so that it can be tried again.
      const missed = found.filter((f) => !f.card && !f.error);
      const failed = found.filter((f) => f.error);
      await saveRows(matched, missed.map((f) => f.row));
      unmatched.push(...missed.map(({ row, reason }) => ({ row, reason, kept: true })), ...failed.map(({ row, error }) => ({ row, reason: error.message, kept: false })));
      added += [...matched, ...missed].reduce((sum, { row }) => sum + row.quantity, 0);
      onProgress?.({ done: Math.min(i + CHUNK, rows.length), total: rows.length });
    }
    return { added, unmatched };
  }

  // Puts back every copy in the file that isn't here now. Doing it twice changes nothing.
  async function applyRecords({ rows, alerts = [], history = [] }, onProgress) {
    const records = [...rows.map((r) => r.record), ...alerts].map((r) => ({ ...mergeRecords(r, r), spareId: randomId(16) }));
    let added = 0;
    for (let i = 0; i < records.length; i += CHUNK) {
      const chunk = records.slice(i, i + CHUNK);
      added += await engine.mutate([DEVICE, ...chunk.flatMap((r) => [['records', r.id], ['records', r.spareId]])], (tx) => {
        let copies = 0;
        for (const { spareId, ...record } of chunk) {
          const before = tx.get('records', record.id);
          const [ours, theirs] = (before && moveApart(before, record, { device: deviceOf(tx), spareId })) || [];
          if (ours) tx.put('records', spareId, ours);
          const merged = theirs ?? mergeIn(before, record);
          const missing = quantityOf(record) - quantityOf(merged);
          const next = missing > 0 ? addCopies(merged, deviceOf(tx), missing) : merged;
          tx.put('records', record.id, next);
          if (!isAlert(record)) copies += quantityOf(next) - quantityOf(before);
        }
        return copies;
      });
      onProgress?.({ done: Math.min(i + CHUNK, records.length), total: records.length });
    }
    if (history.length) {
      await engine.mutate([['meta', 'history']], (tx) => {
        const ours = tx.get('meta', 'history')?.value || [];
        const days = new Set(ours.map((p) => p.date));
        tx.put('meta', 'history', { value: [...ours, ...history.filter((p) => !days.has(p.date))].sort((a, b) => (a.date < b.date ? -1 : 1)) });
      });
    }
    return { added, unmatched: [] };
  }

  return {
    async applyImport(preview, { onProgress } = {}) {
      const fromBackup = preview.rows.filter((r) => r.record);
      const result = fromBackup.length || preview.alerts?.length ? await applyRecords({ ...preview, rows: fromBackup }, onProgress) : await applyRows(preview.rows, onProgress);
      if (result.added) onAdded();
      return result;
    },
  };
}
