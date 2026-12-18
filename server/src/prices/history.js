// Price history of one TCGplayer group, kept in one blob:
//   { last: day, rows: { '<productId>-<finishKey>': [day, cents, day, cents, ...] } }
// Days count from 1970-01-01. A pair is stored only when the price changed, so most rows stay short.
// Prices older than 90 days are thinned to one a week, and older than 400 days are dropped.

const DAY_MS = 86400000;
const KEEP_DAYS = 400;
const DAILY_DAYS = 90;

export const dayNumber = (date) => Math.floor(new Date(date).getTime() / DAY_MS);
const dayString = (day) => new Date(day * DAY_MS).toISOString().slice(0, 10);

function thin(row, today) {
  const out = [];
  for (let i = 0; i < row.length; i += 2) {
    const day = row[i];
    const next = row[i + 2];
    // A dropped price still held until the next change, so the last one before the cut-off stays.
    if (next !== undefined && next <= today - KEEP_DAYS) continue;
    const old = day < today - DAILY_DAYS;
    if (old && out.length && Math.floor(out[out.length - 2] / 7) === Math.floor(day / 7)) out.splice(-2);
    out.push(day, row[i + 1]);
  }
  return out;
}

/** Adds one day's prices (as stored in the group's price blob) to its history. */
export function addDay(history, prices, day) {
  const rows = { ...history?.rows };
  for (const [productId, byFinish] of Object.entries(prices)) {
    for (const [finishKey, [market]] of Object.entries(byFinish)) {
      if (market == null) continue;
      const key = `${productId}-${finishKey}`;
      const cents = Math.round(market * 100);
      const row = [...(rows[key] || [])];
      if (row[row.length - 2] === day) row.splice(-2);
      if (row[row.length - 1] !== cents) row.push(day, cents);
      rows[key] = thin(row, day);
    }
  }
  return { last: Math.max(history?.last ?? 0, day), rows };
}

/** One row as [['2026-12-06', 1.23], ...], ending with the latest day prices were checked. */
export function pointsOf(history, key) {
  const row = history?.rows?.[key];
  if (!row?.length) return [];
  const points = [];
  for (let i = 0; i < row.length; i += 2) points.push([dayString(row[i]), row[i + 1] / 100]);
  if (history.last > row[row.length - 2]) points.push([dayString(history.last), row[row.length - 1] / 100]);
  return points;
}
