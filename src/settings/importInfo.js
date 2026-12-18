// Everything about bringing in a file except the screen (the store reads and saves the cards).

const FORMATS = { pokeyfire: 'Poke Fire', collectr: 'Collectr', tcgplayer: 'TCGplayer', csv: 'Spreadsheet' };
// Saved a few at a time, so progress shows and it can be stopped.
const BATCH = 40;
const REMEMBERED = 20;
export const MAX_BYTES = 10 * 1024 * 1024;

const startsWith = (bytes, ...first) => first.every((b, i) => bytes[i] === b);

/** The text in a file, whichever way its spreadsheet program wrote it. Throws a message fit to show. */
export function decodeFile(bytes) {
  if (bytes.length > MAX_BYTES) throw new Error('That file is too big. The most we can read is 10 MB.');
  if (startsWith(bytes, 0x50, 0x4b, 3, 4) || startsWith(bytes, 0xd0, 0xcf, 0x11, 0xe0)) throw new Error('That’s an Excel file. Save it as CSV first, then choose the CSV.');
  if (startsWith(bytes, 0x25, 0x50, 0x44, 0x46) || startsWith(bytes, 0x89, 0x50, 0x4e, 0x47) || startsWith(bytes, 0xff, 0xd8, 0xff)) throw new Error('That isn’t a spreadsheet. Choose a CSV or JSON file.');
  if (startsWith(bytes, 0xff, 0xfe)) return new TextDecoder('utf-16le').decode(bytes);
  if (startsWith(bytes, 0xfe, 0xff)) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** A short id for a file's contents, the same however its lines end. */
export function fingerprint(text) {
  const body = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim();
  let h = 2166136261;
  for (let i = 0; i < body.length; i++) h = Math.imul(h ^ body.charCodeAt(i), 16777619) >>> 0;
  return `${body.length.toString(36)}-${h.toString(36)}`;
}

/** Adding a spreadsheet twice doubles its cards; our own full copy only puts back what's missing. */
export const addsCopies = (preview) => preview.rows.length > 0 && !preview.rows.some((r) => r.record);

/** `done` is how many rows were saved, while that isn't all of them. */
export function rememberImport(list, id, at, done) {
  return [{ id, at, ...(done && { done }) }, ...(list || []).filter((x) => x.id !== id)].slice(0, REMEMBERED);
}

/** { source, cards, sample, more } to show before anything is saved. */
export function summarize(preview, shown = 4) {
  const cards = preview.rows.reduce((sum, r) => sum + r.quantity, 0);
  return { source: FORMATS[preview.format], cards, rows: preview.rows.length, sample: preview.rows.slice(0, shown), more: Math.max(0, preview.rows.length - shown) };
}

/** "151 · #199 · 2 copies" */
export const rowDetail = (row) => [row.set, row.number && `#${row.number}`, row.quantity > 1 && `${row.quantity.toLocaleString('en-US')} copies`].filter(Boolean).join(' · ');

/**
 * Saves the rows. Resolves to { added, unmatched: [{ row, reason, kept }] }; a row with kept: false
 * isn't saved and can be tried again without doubling anything.
 */
export async function runImport(preview, apply, { onProgress, stopped = () => false } = {}) {
  const { rows } = preview;
  if (!addsCopies(preview)) return apply(preview, { onProgress });
  const result = { added: 0, unmatched: [] };
  const giveUp = (from, reason) => result.unmatched.push(...rows.slice(from).map((row) => ({ row, reason, kept: false })));
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH);
    if (stopped()) {
      giveUp(i, 'You stopped the import.');
      break;
    }
    try {
      const { added, unmatched } = await apply({ ...preview, rows: batch });
      result.added += added;
      result.unmatched.push(...unmatched);
      // Nothing got through at all, so neither will the rest.
      if (!added && unmatched.length === batch.length && unmatched.every((u) => !u.kept)) {
        giveUp(i + BATCH, unmatched[0].reason);
        break;
      }
    } catch (err) {
      giveUp(i, err.message);
      break;
    }
    onProgress?.({ done: Math.min(i + BATCH, rows.length), total: rows.length });
  }
  return result;
}
