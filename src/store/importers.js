// Reads collection files: our own, Collectr's and TCGplayer's exports, and other spreadsheets
// whose columns can be guessed.
import { quantityOf } from '../../shared/merge.js';
import { CONDITIONS } from '../value/condition';
import { fromCell, parseCsv } from './csv';
import { legacyRecords } from './migrate';
import { isAlert } from './records';

const heading = (text) => text.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

// Column names (as `heading` leaves them) for each thing we want, best first.
const COLUMNS = {
  name: ['simple name', 'name', 'product name', 'card name', 'card', 'title', 'pokemon'],
  set: ['set', 'set name', 'expansion', 'series'],
  setCode: ['set code', 'set id'],
  number: ['number', 'card number', 'collector number', 'card no', 'no', 'num'],
  variant: ['variant', 'variance', 'printing', 'finish', 'version', 'foil'],
  condition: ['condition', 'card condition'],
  grade: ['grade', 'grading'],
  gradeCompany: ['grader', 'grading company', 'grade company'],
  quantity: ['quantity', 'qty', 'total quantity', 'count', 'copies', 'owned'],
  override: ['price override', 'my price'],
  price: ['price each', 'price', 'market price', 'tcg market price', 'tcgplayer market price', 'value', 'current price'],
  paid: ['paid', 'average cost paid', 'purchase price', 'cost', 'price paid', 'cost basis', 'buy price'],
  date: ['date', 'date added', 'purchase date', 'added'],
  lang: ['language', 'lang'],
  cardId: ['cardid', 'card id'],
  productId: ['product id', 'tcgplayer id', 'tcgplayer product id', 'productid'],
  note: ['notes', 'note', 'comments'],
  game: ['category', 'product line', 'game'],
  watchlist: ['watchlist'],
};

function columnsOf(header) {
  const names = header.map(heading);
  const found = {};
  for (const [key, options] of Object.entries(COLUMNS)) {
    const at = options.map((o) => names.indexOf(o)).find((i) => i >= 0);
    if (at !== undefined) found[key] = at;
  }
  return found;
}

function formatOf(header) {
  const names = new Set(header.map(heading));
  if (names.has('cardid') && names.has('variant')) return 'pokeyfire';
  if (names.has('product name') && (names.has('variance') || names.has('portfolio name'))) return 'collectr';
  if (names.has('tcgplayer id') || (names.has('simple name') && names.has('printing')) || (names.has('sku') && names.has('product id'))) return 'tcgplayer';
  return 'csv';
}

/** "$1,234.50", "1.234,50 €" and "12,5" to a number, or null. */
export function readMoney(text) {
  let t = String(text ?? '').replace(/[^\d.,-]/g, '');
  if (!/\d/.test(t)) return null;
  const comma = t.lastIndexOf(',');
  const dot = t.lastIndexOf('.');
  // Whichever comes last is the decimal point, unless it's a lone thousands comma.
  const decimalComma = comma > dot && (dot >= 0 || !/,\d{3}$/.test(t));
  t = decimalComma ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function readCondition(text) {
  const t = text.toLowerCase();
  const code = CONDITIONS.find((c) => t.trim() === c.key.toLowerCase());
  if (code) return code.key;
  if (/damaged|^poor|^dmg/.test(t)) return 'DMG';
  if (/heav|^hp\b/.test(t)) return 'HP';
  if (/moderate|^mp\b/.test(t)) return 'MP';
  if (/light|^lp\b|excellent/.test(t)) return 'LP';
  return 'NM';
}

const COMPANIES = [['PSA', /\bpsa\b/i], ['BGS', /\bbgs\b|beckett/i], ['CGC', /\bcgc\b/i], ['SGC', /\bsgc\b/i], ['TAG', /\btag\b/i]];

function readGrade(grade, company) {
  const text = `${company} ${grade}`;
  const found = COMPANIES.find(([, pattern]) => pattern.test(text) || pattern.test(text.replace(/(\d)/, ' $1')));
  const value = /\d+(\.\d+)?/.exec(grade)?.[0];
  return found && value ? { company: found[0], value: String(Number(value)) } : null;
}

// 'other' is a language the catalogue doesn't have.
function readLanguage(column, elsewhere) {
  if (/japan|^jp$|^ja$/i.test(column) || /japan/i.test(elsewhere)) return 'ja';
  return !column || /^en/i.test(column) ? 'en' : 'other';
}

const readDate = (text) => {
  const ms = /\d/.test(text) ? Date.parse(/^\d{4}-\d\d-\d\d$/.test(text) ? `${text}T12:00:00` : text) : NaN;
  return Number.isNaN(ms) ? null : ms;
};

// Excel turns "4" into "4.0" now and then, and TCGplayer writes "199/165".
function readNumber(text) {
  const [number, total] = text.replace(/^#/, '').replace(/^(\d+)\.0$/, '$1').split('/');
  return { number: (number || '').trim(), total: /^\d+$/.test((total || '').trim()) ? Number(total) : null };
}

function readRow(cells, columns, line, format) {
  const cell = (key) => (columns[key] === undefined ? '' : fromCell(cells[columns[key]] ?? ''));
  const name = cell('name');
  const game = cell('game');
  const problem = (message) => ({ problem: { line, message, text: name || cells.filter(Boolean).join(', ').slice(0, 80) } });
  if (!name) return problem('There’s no card name on this row.');
  if (game && !/pok[eé]mon/i.test(game)) return problem(`This is a ${game} card, not a Pokémon card.`);
  if (/^(true|yes|1)$/i.test(cell('watchlist'))) return problem('This is on your watchlist, so it wasn’t counted as owned.');
  const quantity = cell('quantity') ? Math.floor(readMoney(cell('quantity')) ?? NaN) : 1;
  if (Number.isNaN(quantity)) return problem('The quantity isn’t a number.');
  if (quantity < 1) return problem('The quantity is 0.');

  const condition = cell('condition');
  const { number, total } = readNumber(cell('number') || (/ - ([A-Z]*\d+[a-z]?\/[A-Z]*\d+)/.exec(name)?.[1] ?? ''));
  const variant = cell('variant') || (/holofoil|1st edition|unlimited/i.test(condition) ? condition.replace(/^(near mint|lightly played|moderately played|heavily played|damaged)\s*/i, '') : '');
  return {
    row: {
      line,
      name,
      set: cell('set'),
      setCode: cell('setCode'),
      number,
      total,
      variant,
      condition: readCondition(condition),
      grade: readGrade(cell('grade'), cell('gradeCompany')),
      quantity: Math.min(quantity, 9999),
      ownPrice: readMoney(cell('override')) || null,
      price: readMoney(cell('price')) || null,
      // Collectr writes 0 when nothing was entered.
      paid: format === 'collectr' ? readMoney(cell('paid')) || null : readMoney(cell('paid')),
      date: readDate(cell('date')),
      lang: cell('cardId').startsWith('jp-') ? 'ja' : readLanguage(cell('lang'), `${game} ${condition}`),
      cardId: cell('cardId') || null,
      productId: Number(cell('productId')) || null,
      note: cell('note'),
    },
  };
}

function readCsv(text) {
  const [header = [], ...lines] = parseCsv(text);
  const columns = columnsOf(header);
  const format = formatOf(header);
  if (columns.name === undefined) return { format, rows: [], problems: [{ line: 1, message: 'We couldn’t find a column with card names in this file.', text: header.join(', ').slice(0, 80) }] };
  const rows = [];
  const problems = [];
  lines.forEach((cells, i) => {
    const { row, problem } = readRow(cells, columns, i + 2, format);
    if (row) rows.push(row);
    else problems.push(problem);
  });
  if (!lines.length) problems.push({ line: 1, message: 'There are no cards in this file.', text: '' });
  return { format, rows, problems };
}

const isRecord = (r) => r && typeof r.id === 'string' && r.fields?.name && r.counts && typeof r.counts === 'object';

function fromRecords(records, skipped) {
  const cards = records.filter((r) => !isAlert(r) && quantityOf(r) > 0);
  return {
    format: 'pokeyfire',
    rows: cards.map((record) => ({ name: record.fields.name, set: record.fields.setName, number: record.fields.number, quantity: quantityOf(record), record })),
    alerts: records.filter((r) => isAlert(r) && quantityOf(r) > 0),
    problems: skipped ? [{ line: null, message: `${skipped} ${skipped === 1 ? 'entry' : 'entries'} in this file couldn’t be read.`, text: '' }] : [],
  };
}

function readJson(text) {
  const data = JSON.parse(text);
  if (Array.isArray(data?.records)) {
    const records = data.records.filter(isRecord);
    const history = Array.isArray(data.history) ? data.history.filter((p) => /^\d{4}-\d\d-\d\d$/.test(p?.date) && Number.isFinite(p.total)) : [];
    return { ...fromRecords(records, data.records.length - records.length), history };
  }
  // What older versions of the app saved.
  const { records, skipped } = legacyRecords(data);
  return fromRecords(records, skipped);
}

/** { format, rows, problems: [{ line, message, text }] }. Never throws. Nothing is saved yet. */
export function importText(text, fileName = '') {
  const body = String(text ?? '').replace(/^﻿/, '').trim();
  if (/^[{[]/.test(body) || /\.json$/i.test(fileName)) {
    try {
      return readJson(body);
    } catch {
      return { format: 'pokeyfire', rows: [], problems: [{ line: 1, message: 'This file is damaged, or it isn’t from Poke Fire.', text: '' }] };
    }
  }
  return readCsv(body);
}
