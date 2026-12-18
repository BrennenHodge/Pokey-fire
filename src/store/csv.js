/** Text to rows of cells. Copes with quotes, line breaks inside quotes, BOMs, and ; or tab instead of commas. */
export function parseCsv(input) {
  let text = String(input).replace(/^﻿/, '');
  const named = /^sep=(.)\r?\n/i.exec(text); // Excel's way of naming the separator
  if (named) text = text.slice(named[0].length);
  const header = text.slice(0, text.search(/[\r\n]|$/)).replace(/"[^"]*"/g, '');
  const count = (ch) => header.split(ch).length;
  const separator = named?.[1] ?? [',', ';', '\t'].reduce((best, ch) => (count(ch) > count(best) ? ch : best));

  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const endCell = () => {
    row.push(cell);
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (row.some((c) => c.trim())) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (ch === '"' && !cell.trim()) {
      quoted = true;
      cell = '';
    } else if (ch === separator) endCell();
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else cell += ch;
  }
  endRow();
  return rows;
}

// A spreadsheet runs a cell that starts like this as a formula.
const FORMULA = /^[=+\-@\t\r]/;

const toCell = (value) => {
  let text = String(value ?? '');
  if (typeof value !== 'number' && FORMULA.test(text)) text = `'${text}`;
  return /[",;\r\n\t]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** Undoes the apostrophe toCell adds. */
export const fromCell = (text) => {
  const t = text.trim();
  return t[0] === "'" && FORMULA.test(t.slice(1)) ? t.slice(1) : t;
};

/** Rows of cells to text that opens properly in Excel. */
export const formatCsv = (rows) => `﻿${rows.map((row) => row.map(toCell).join(',')).join('\r\n')}\r\n`;
