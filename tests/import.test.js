import { describe, expect, test, vi } from 'vitest';
import { formatCsv, fromCell, parseCsv } from '../src/store/csv';
import { importText, readMoney } from '../src/store/importers';
import { pickMatch } from '../src/store/transfer';
import { card, fakeApi, ready, variant } from './store-helpers.js';

const brief = (id, name, number, setName, setTotal, extra) => ({ id, lang: 'en', name, number, setId: id.slice(0, id.lastIndexOf('-')), setName, setTotal, image: 'https://img/low.webp', rarity: null, ...extra });
const CATALOGUE = [
  brief('sv03.5-199', 'Charizard ex', '199', '151', 165),
  brief('sv03-199', 'Toedscool', '199', 'Obsidian Flames', 197),
  brief('base1-4', 'Charizard', '4', 'Base Set', 102),
  brief('base4-4', 'Charizard', '4', 'Base Set 2', 130),
  brief('swsh7-215', 'Umbreon VMAX', '215', 'Evolving Skies', 203),
  brief('base1-58', 'Pikachu', '058', 'Base Set', 102),
];
const VARIANTS = [variant('tp-1-normal', 3, { label: 'Normal', finish: 'normal', productId: 1 }), variant('tp-1-holofoil', 100, { label: 'Holofoil', productId: 1 }), variant('tp-2-reverse-holofoil', 20, { label: 'Reverse Holofoil', finish: 'reverse-holofoil', productId: 2 })];

// Finds cards by the first word of the query, like a search that returns far too much.
const search = vi.fn(async (q, { lang }) => ({ results: CATALOGUE.filter((c) => c.lang === lang && c.name.toLowerCase().split(' ')[0] === q.toLowerCase().split(' ')[0]), total: 0 }));
const shop = (overrides) => fakeApi({ search, prices: vi.fn(async (ids) => ({ prices: Object.fromEntries(ids.map((id) => [id, { variants: VARIANTS }])), missing: [] })), card: async () => Promise.reject(Object.assign(new Error('Card not found.'), { status: 404 })), ...overrides });

const COLLECTR = `Portfolio Name,Category,Set,Product Name,Card Number,Rarity,Variance,Grade,Card Condition,Average Cost Paid,Quantity,Market Price (As of 2026-12-01),Price Override,Watchlist,Date Added,Notes
Main,Pokemon,Scarlet & Violet 151,Charizard ex,199/165,Special Illustration Rare,Holofoil,Ungraded,Near Mint,0,2,310.5,0,false,2026-01-15,"Pulled it, myself"
Main,Pokemon,Base Set,Charizard,4/102,Holo Rare,Holofoil,PSA 9.0 MINT,Near Mint,900,1,"1,850.00",2000,false,2026-02-01,
Main,Pokemon,Evolving Skies,Umbreon VMAX (Alternate Art Secret),215/203,Secret Rare,Holofoil,Ungraded,Lightly Played,0,1,900,0,true,2026-02-01,
Main,Magic: The Gathering,Alpha,Black Lotus,233,Rare,Normal,Ungraded,Near Mint,0,1,9000,0,false,2026-02-01,
Main,Pokemon,Crown Zenith,Crown Zenith Elite Trainer Box,,,Normal,Ungraded,Near Mint,50,1,75.25,0,false,2026-02-01,`;

const TCGPLAYER = `Quantity,Name,Simple Name,Set,Card Number,Set Code,Printing,Condition,Language,Rarity,Product ID,SKU,Price,Price Each
3,Charizard ex - 199/165,Charizard ex,SV: Scarlet & Violet 151,199/165,MEW,Holofoil,Near Mint,English,Special Illustration Rare,1,555,$930.00,$310.00
1,Pikachu,Pikachu,Base Set (Shadowless),058/102,BS,Normal,Damaged,English,Common,9,556,$4.00,$4.00
1,Glurak,Glurak,Base Set,4/102,BS,Holofoil,Near Mint,German,Rare,9,557,$80.00,$80.00`;

describe('reading CSV', () => {
  test.each([
    ['quotes, commas and line breaks in cells', 'a,b\n"x, ""y""","one\ntwo"\n', [['a', 'b'], ['x, "y"', 'one\ntwo']]],
    ['a BOM and Windows line endings', '﻿a,b\r\n1,2\r\n', [['a', 'b'], ['1', '2']]],
    ['old Mac line endings', 'a,b\r1,2', [['a', 'b'], ['1', '2']]],
    ['semicolons', 'a;b\n1,5;2', [['a', 'b'], ['1,5', '2']]],
    ['tabs', 'a\tb\n1\t2', [['a', 'b'], ['1', '2']]],
    ['Excel’s sep line', 'sep=;\r\na;b,c\r\n1;2', [['a', 'b,c'], ['1', '2']]],
    ['blank lines, short rows and a missing last line break', 'a,b\n\n,\n1', [['a', 'b'], ['1']]],
    ['a quote inside a cell', 'a\n5" tall', [['a'], ['5" tall']]],
    ['a quote that never closes', 'a\n"x', [['a'], ['x']]],
    ['nothing', '', []],
  ])('%s', (_name, text, rows) => expect(parseCsv(text)).toEqual(rows));

  test('what we write reads back the same, and can’t run as a formula', () => {
    const rows = [['=HYPERLINK("x")', '+1', '-1', '@x', 'a,b', 'a"b', 'two\nlines', 'plain', -4.5, null]];
    const text = formatCsv(rows);
    expect(text.startsWith('﻿')).toBe(true);
    for (const cell of parseCsv(text)[0].slice(0, 4)) expect(cell[0]).toBe("'");
    expect(parseCsv(text)[0].map(fromCell)).toEqual(['=HYPERLINK("x")', '+1', '-1', '@x', 'a,b', 'a"b', 'two\nlines', 'plain', '-4.5', '']);
  });

  test.each([['$1,234.50', 1234.5], ['1.234,50 €', 1234.5], ['12,5', 12.5], ['1,234', 1234], ['0', 0], ['', null], ['n/a', null], ['-3', null]])('money: %s', (text, n) => expect(readMoney(text)).toBe(n));
});

describe('recognising files', () => {
  test('Collectr', () => {
    const { format, rows, problems } = importText(COLLECTR, 'export.csv');
    expect(format).toBe('collectr');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ name: 'Charizard ex', set: 'Scarlet & Violet 151', number: '199', total: 165, variant: 'Holofoil', condition: 'NM', grade: null, quantity: 2, price: 310.5, ownPrice: null, paid: null, note: 'Pulled it, myself', lang: 'en' });
    expect(new Date(rows[0].date).getFullYear()).toBe(2026);
    expect(rows[1]).toMatchObject({ grade: { company: 'PSA', value: '9' }, paid: 900, price: 1850, ownPrice: 2000 });
    expect(problems.map((p) => [p.line, p.text])).toEqual([[4, 'Umbreon VMAX (Alternate Art Secret)'], [5, 'Black Lotus']]);
  });

  test('TCGplayer', () => {
    const { format, rows } = importText(TCGPLAYER, 'collection.csv');
    expect(format).toBe('tcgplayer');
    expect(rows[0]).toMatchObject({ name: 'Charizard ex', set: 'SV: Scarlet & Violet 151', number: '199', total: 165, variant: 'Holofoil', quantity: 3, price: 310, productId: 1, lang: 'en' });
    expect(rows[1]).toMatchObject({ condition: 'DMG', number: '058' });
    expect(rows[2].lang).toBe('other');
  });

  test('TCGplayer’s seller list, which keeps the printing in the condition', () => {
    const { format, rows } = importText('TCGplayer Id,Product Line,Set Name,Product Name,Number,Rarity,Condition,TCG Market Price,Total Quantity\n123,Pokemon,SV03: Obsidian Flames,Toedscool - 199/197,199/197,IR,Lightly Played Reverse Holofoil,$4.20,2\n124,Pokemon Japan,X,Pikachu,1,C,Near Mint - Japanese,$1,1', 'a.csv');
    expect(format).toBe('tcgplayer');
    expect(rows).toMatchObject([{ condition: 'LP', variant: 'Reverse Holofoil', quantity: 2, productId: 123, price: 4.2 }, { lang: 'ja', condition: 'NM' }]);
  });

  test('any spreadsheet with sensible columns', () => {
    const { format, rows, problems } = importText('Card;Expansion;No;Qty;Cost;Grade\nPikachu;Base Set;58;2;1,50;CGC9.5\nMew;;;x;;\nEevee;;;0;;\n;x;;;;', 'mine.csv');
    expect(format).toBe('csv');
    expect(rows).toMatchObject([{ name: 'Pikachu', set: 'Base Set', number: '58', quantity: 2, paid: 1.5, grade: { company: 'CGC', value: '9.5' } }]);
    expect(problems.map((p) => p.line)).toEqual([3, 4, 5]);
  });

  test.each([['nonsense', 'hello there'], ['an empty file', ''], ['a broken JSON file', '{"records": ['], ['someone else’s JSON', '{"cards": 1}'], ['a list', '[1]'], ['nothing', undefined]])('%s is reported, not thrown', (_name, text) => {
    const { rows, problems } = importText(text, 'x.json');
    expect(rows).toEqual([]);
    expect(problems).toHaveLength(1);
  });
});

describe('matching rows to cards', () => {
  const row = (patch) => ({ name: 'Charizard', set: '', setCode: '', number: '4', total: null, lang: 'en', cardId: null, ...patch });
  const id = (patch, list = CATALOGUE) => pickMatch(row(patch), list)?.card.id ?? null;

  test('by set name, however it’s written', () => {
    expect(id({ set: 'Base Set' })).toBe('base1-4');
    expect(id({ set: 'Base Set 2' })).toBe('base4-4');
    expect(id({ name: 'Charizard ex - 199/165', set: 'SV: Scarlet & Violet 151', number: '199' })).toBe('sv03.5-199');
    expect(id({ name: 'Umbreon VMAX (Alternate Art Secret)', set: 'SWSH07: Evolving Skies', number: '215' })).toBe('swsh7-215');
    expect(id({ name: 'Pikachu', set: 'Base Set (Shadowless)', number: '58' })).toBe('base1-58');
  });

  test('by the printed total, when there’s no set', () => expect(id({ total: 130 })).toBe('base4-4'));

  test('never by guessing', () => {
    expect(id({})).toBeNull(); // two Charizards numbered 4
    expect(id({ number: '', set: 'Nowhere' })).toBeNull();
    expect(id({ set: 'Base Set', number: '5' })).toBeNull();
    expect(id({ name: 'Blastoise', set: 'Base Set' })).toBeNull();
    expect(id({ set: 'Base Set' }, [])).toBeNull();
  });

  test('a lone match with the wrong set is marked for checking', () => {
    expect(pickMatch(row({ name: 'Umbreon VMAX', number: '215', set: 'Promo' }), CATALOGUE)).toMatchObject({ sure: false });
  });
});

describe('importing', () => {
  test('a Collectr file: matched cards, own prices, and the rest kept as they are', async () => {
    const { store } = await ready({ api: shop() });
    const onProgress = vi.fn();
    const result = await store.applyImport(store.importText(COLLECTR, 'c.csv'), { onProgress });
    expect(result.added).toBe(4);
    expect(result.unmatched).toMatchObject([{ kept: true, row: { name: 'Crown Zenith Elite Trainer Box' } }]);
    expect(onProgress).toHaveBeenLastCalledWith({ done: 3, total: 3 });
    const by = (name) => store.items().find((i) => i.name.startsWith(name));
    expect(by('Charizard ex')).toMatchObject({ cardId: 'sv03.5-199', quantity: 2, variant: 'tp-1-holofoil', price: 100, note: 'Pulled it, myself', needsCheck: false });
    expect(store.items().find((i) => i.cardId === 'base1-4')).toMatchObject({ grade: { company: 'PSA', value: '9' }, paid: 900, price: 2000, manualPrice: 2000 });
    expect(by('Crown')).toMatchObject({ manual: true, cardId: null, price: 75.25, paid: 50, quantity: 1 });
  });

  test('a TCGplayer file: the printing by name, and a German card never gets an English price', async () => {
    const { store } = await ready({ api: shop() });
    const result = await store.applyImport(store.importText(TCGPLAYER, 't.csv'));
    expect(result.added).toBe(5);
    expect(store.items().find((i) => i.cardId === 'sv03.5-199')).toMatchObject({ variant: 'tp-1-holofoil', quantity: 3 });
    expect(store.items().find((i) => i.cardId === 'base1-58')).toMatchObject({ variant: 'tp-1-normal', condition: 'DMG' });
    expect(store.items().find((i) => i.name === 'Glurak')).toMatchObject({ manual: true, price: 80, cardId: null, lang: 'other' });
  });

  test('an unclear printing takes the cheapest one and asks', async () => {
    const { store } = await ready({ api: shop() });
    await store.applyImport(store.importText('name,set,number\nCharizard,Base Set,4', 'x.csv'));
    expect(store.items()).toMatchObject([{ variant: 'tp-1-normal', needsCheck: true }]);
  });

  test('when the server goes away, nothing is guessed and the rest can be tried again', async () => {
    const down = Object.assign(new Error('You’re offline.'), { status: 0 });
    const api = shop({ search: vi.fn(async () => Promise.reject(down)) });
    const { store } = await ready({ api });
    const preview = store.importText(TCGPLAYER, 't.csv');
    preview.rows.pop();
    const result = await store.applyImport(preview);
    expect(result).toMatchObject({ added: 0, unmatched: [{ kept: false, reason: 'You’re offline.' }, { kept: false }] });
    expect(store.items()).toEqual([]);
    api.search.mockImplementation(search);
    expect(await store.applyImport({ ...preview, rows: result.unmatched.map((u) => u.row) })).toEqual({ added: 4, unmatched: [] });
  });

  test('prices failing doesn’t leave cards that can never be priced', async () => {
    const { store } = await ready({ api: shop({ prices: async () => Promise.reject(Object.assign(new Error('Busy.'), { status: 503 })) }) });
    const result = await store.applyImport(store.importText('name,set,number\nCharizard,Base Set,4', 'x.csv'));
    expect(result).toMatchObject({ added: 0, unmatched: [{ kept: false, reason: 'Busy.' }] });
  });

  test('slows down when asked to', async () => {
    const busy = Object.assign(new Error('Slow down.'), { status: 429, retryAfter: 5 });
    const wait = vi.fn(async () => {});
    const { store } = await ready({ wait, api: shop({ search: vi.fn(search).mockRejectedValueOnce(busy) }) });
    expect((await store.applyImport(store.importText('name,set,number\nCharizard,Base Set,4', 'x.csv'))).added).toBe(1);
    expect(wait).toHaveBeenCalledWith(5000);
  });
});

describe('our own files', () => {
  async function collection() {
    const made = await ready({ api: shop() });
    const { itemId } = await made.store.collection.addCard(card('sv03.5-199', VARIANTS), 'tp-1-holofoil', { quantity: 2, grade: { company: 'PSA', value: '10' } });
    await made.store.collection.updateItem(itemId, { note: '=cmd', paid: 7, manualPrice: 500 });
    await made.store.collection.addCard(card('base1-4', VARIANTS, { name: 'Charizard', number: '4', set: { id: 'base1', name: 'Base Set', total: 102 } }), 'tp-2-reverse-holofoil');
    await made.store.alerts.add({ cardId: 'base1-4', variant: 'x', name: 'Charizard', direction: 'above', target: 5 });
    return made;
  }

  test('CSV opens in a spreadsheet and comes back', async () => {
    const { store } = await collection();
    const csv = store.exportCsv();
    expect(csv.split('\r\n')[0]).toBe('﻿name,set,number,variant,condition,grade,quantity,price,paid,date,cardId,language');
    expect(csv).toContain('Charizard ex,151,199,Holofoil,NM,PSA 10,2,500,7,2026-12-06,sv03.5-199,English');
    const { store: other } = await ready({ api: shop() });
    const preview = other.importText(csv, 'cards.csv');
    expect(preview.format).toBe('pokeyfire');
    expect(await other.applyImport(preview)).toEqual({ added: 3, unmatched: [] });
    const brief = (s) => s.items().map((i) => [i.cardId, i.variant, i.quantity, i.condition, i.grade, i.paid]).sort();
    expect(brief(other)).toEqual(brief(store));
  });

  test.each([['today’s', true], ['an older', false]])('a Japanese card in %s CSV stays Japanese', async (_name, withLanguage) => {
    const japanese = card('jp-716756', VARIANTS, { lang: 'ja', name: 'Pikachu', number: '058', set: { id: 'jp-g1', name: 'Base Set', total: 102 } });
    const api = shop({ card: vi.fn(async () => japanese) });
    const { store } = await ready({ api });
    await store.collection.addCard(japanese, 'tp-1-holofoil');
    const csv = withLanguage ? store.exportCsv() : store.exportCsv().replace(',language', '').replace(',Japanese', '');
    const { store: other } = await ready({ api });
    await other.applyImport(other.importText(csv, 'cards.csv'));
    expect(other.items()).toMatchObject([{ cardId: 'jp-716756', lang: 'ja', manual: false }]);
    expect(search).not.toHaveBeenCalledWith(expect.stringContaining('Pikachu'), { lang: 'ja' });
  });

  test('JSON brings everything back, and twice is the same as once', async () => {
    const { store } = await collection();
    const json = store.exportJson();
    const { store: other } = await ready();
    const preview = other.importText(json, 'cards.json');
    expect(preview).toMatchObject({ format: 'pokeyfire', problems: [] });
    expect(preview.rows).toHaveLength(2);
    expect(await other.applyImport(preview)).toEqual({ added: 3, unmatched: [] });
    expect(await other.applyImport(preview)).toEqual({ added: 0, unmatched: [] });
    expect(other.items()).toEqual(expect.arrayContaining(store.items()));
    expect(other.alertList()).toHaveLength(1);
  });

  test('JSON brings back cards that were deleted since, without doubling the rest', async () => {
    const { store } = await collection();
    const json = store.exportJson();
    await store.collection.clearAll();
    await store.collection.addCard(card('base1-4', VARIANTS), 'tp-2-reverse-holofoil');
    expect(await store.applyImport(store.importText(json, 'x.json'))).toEqual({ added: 2, unmatched: [] });
    expect(store.items().reduce((n, i) => n + i.quantity, 0)).toBe(3);
  });

  test('JSON has no keys in it that would let someone else in', async () => {
    const { store } = await collection();
    await store.setSetting('share', { id: 'abc', key: 'sekrit' });
    expect(store.exportJson()).not.toContain('sekrit');
  });

  test('a file saved by an older version', async () => {
    const { store } = await ready();
    const text = JSON.stringify({ theme: 'dark', items: [{ id: 'a', cardId: 'base1-4', name: 'Charizard', quantity: 2, price: 10, variant: 'holofoil' }, null] });
    const preview = store.importText(text, 'old.json');
    expect(preview.problems).toHaveLength(1);
    expect((await store.applyImport(preview)).added).toBe(2);
    expect(store.items()).toMatchObject([{ cardId: 'base1-4', quantity: 2, price: 10 }]);
  });

  test('value history comes back without overwriting today’s', async () => {
    const { store } = await ready();
    const text = JSON.stringify({ records: [{ id: 'a', fields: { name: 'X' }, counts: { d: { n: 1, v: 1 } } }], history: [{ date: '2026-01-01', total: 5, cards: 1 }, { date: 'bad', total: 5 }] });
    await store.applyImport(store.importText(text, 'x.json'));
    expect(store.history()).toEqual([{ date: '2026-01-01', total: 5, cards: 1 }]);
  });
});
