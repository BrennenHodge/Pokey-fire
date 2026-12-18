// The benchmark's bookkeeping: labels.csv, and turning scans into a report.

const HEADER = ['file', 'cardId', 'variant', 'notes'];
export const NOT_A_CARD = '-';

/** labels.csv -> [{ file, cardId, variant, notes }] */
export function parseLabels(csv) {
  const rows = [];
  let row = [''];
  let quoted = false;
  const text = `${csv.replace(/^﻿/, '').replace(/\r\n?/g, '\n').trimEnd()}\n`;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') row[row.length - 1] += ch;
      else if (text[i + 1] === '"') row[row.length - 1] += text[(i += 1)];
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') row.push('');
    else if (ch === '\n') {
      rows.push(row);
      row = [''];
    } else row[row.length - 1] += ch;
  }
  const [header, ...body] = rows;
  if (header.join() !== HEADER.join()) throw new Error(`labels.csv must start with ${HEADER.join()}`);
  return body.filter((r) => r[0] && r[1]).map((r) => Object.fromEntries(HEADER.map((name, i) => [name, (r[i] || '').trim()])));
}

const cell = (value) => (/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);

/** [{ file, ... }] -> labels.csv */
export const formatLabels = (labels) => [HEADER, ...labels.map((l) => HEADER.map((name) => cell(l[name] || '')))].map((r) => `${r.join()}\n`).join('');

/** The value a share `p` of the list is at or below. */
export function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] ?? null;
}

/** Did this scan get the labelled card? For a photo that isn't a card, the right answer is none. */
const isRight = ({ label, status, ids }) => (label.cardId === NOT_A_CARD ? status === 'none' : ids[0] === label.cardId);

/** scans: [{ label, status, reason, ids, variant, reading, ms, usd }], or { label, error } for one that failed. */
export function summarize(scans) {
  const done = scans.filter((s) => !s.error);
  const sure = done.filter((s) => s.status === 'sure');
  const withVariant = done.filter((s) => s.label.variant && isRight(s));
  const billed = done.filter((s) => s.usd >= 0);
  return {
    scans: scans.length,
    failed: scans.length - done.length,
    right: done.filter(isRight).length,
    listed: done.filter((s) => isRight(s) || s.ids.includes(s.label.cardId)).length,
    sure: sure.length,
    sureRight: sure.filter(isRight).length,
    variants: withVariant.length,
    variantsRight: withVariant.filter((s) => s.variant === s.label.variant).length,
    p50: percentile(done.map((s) => s.ms), 0.5),
    p95: percentile(done.map((s) => s.ms), 0.95),
    usdPer1000: billed.length ? (1000 * billed.reduce((sum, s) => sum + s.usd, 0)) / billed.length : null,
    wrong: scans.filter((s) => s.error || !isRight(s)),
  };
}

const share = (n, of) => (of ? `${((100 * n) / of).toFixed(1)}% (${n}/${of})` : 'none');
const seconds = (ms) => (ms === null ? 'unknown' : `${(ms / 1000).toFixed(1)} s`);

export function report(config, scans) {
  const s = summarize(scans);
  const lines = [
    `## ${config}`,
    '',
    `- Exact card: ${share(s.right, s.scans)}`,
    `- Card among the matches: ${share(s.listed, s.scans)}`,
    `- Sure: ${share(s.sure, s.scans)}; right when sure: ${share(s.sureRight, s.sure)}`,
    `- Printing right: ${share(s.variantsRight, s.variants)}`,
    `- Time to read: median ${seconds(s.p50)}, 95th percentile ${seconds(s.p95)}`,
    `- Cost per 1,000 scans: ${s.usdPer1000 === null ? 'unknown' : `$${s.usdPer1000.toFixed(2)}`}`,
    `- Failed: ${s.failed}`,
  ];
  if (s.wrong.length) lines.push('', '### Not right', '');
  for (const w of s.wrong) {
    const read = w.reading ? `; read "${[w.reading.name, w.reading.number, w.reading.setTotal, w.reading.setCode, w.reading.lang].filter(Boolean).join(' ')}"` : '';
    const got = w.error ? `failed: ${w.error}` : `${w.status}${w.reason ? ` (${w.reason})` : ''} ${w.ids[0] || ''}`.trim();
    lines.push(`- ${w.status === 'sure' ? '**Wrong but sure** ' : ''}${w.label.file}: expected ${w.label.cardId}, got ${got}${read}`);
  }
  return `${lines.join('\n')}\n`;
}
