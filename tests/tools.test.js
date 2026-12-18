import { expect, test } from 'vitest';
import { listCsv, listText } from '../src/tools/lists';
import { addLines, changePrinting, editLine, EMPTY_SHOW, lineFromCard, followScans, lineFromItem, lineFromSearch, parseAmount, readShow, scannedCards, tradeSummary, unusedScans, usedScans } from '../src/tools/showState';

const brief = { id: 'base1-4', name: 'Charizard', setName: 'Base Set', number: '4', image: 'pic' };
const holo = { key: 'holo', label: 'Holofoil', price: 100 };
const first = { key: 'first', label: '1st Edition', price: 900, estimate: true };
const item = { id: 'i1', cardId: 'base1-58', name: 'Pikachu', setName: 'Base Set', number: '58', variantLabel: 'Unlimited', condition: 'LP', price: 4, priceEstimate: true, quantity: 5, image: null };

test('saved state is completed with whatever it’s missing', () => {
  expect(readShow(undefined)).toEqual(EMPTY_SHOW);
  expect(readShow({ tab: 'trade', give: [1] })).toMatchObject({ tab: 'trade', give: [1], get: [], givePercent: 100 });
});

test('lines say what they are', () => {
  expect(lineFromCard(brief, holo)).toMatchObject({ id: 'base1-4~holo', detail: 'Base Set #4 · Holofoil', price: 100, estimate: false, quantity: 1 });
  expect(lineFromCard(brief, null)).toMatchObject({ id: 'base1-4~none', detail: 'Base Set #4', price: null, variant: null });
  expect(lineFromItem(item)).toMatchObject({ id: 'mine~i1', detail: 'Base Set #58 · Unlimited · Lightly Played', price: 4, estimate: true });
});

test('adding a card again adds a copy; new cards go on top', () => {
  let stack = addLines([], [lineFromCard(brief, holo)]);
  stack = addLines(stack, [lineFromItem(item, 2), lineFromCard(brief, holo)]);
  expect(stack.map((l) => [l.name, l.quantity])).toEqual([['Pikachu', 2], ['Charizard', 2]]);
  expect(addLines(stack, [lineFromItem(item, 5000)])[0].quantity).toBe(999);
});

test('editing a line, and removing it', () => {
  const stack = [lineFromCard(brief, holo)];
  expect(editLine(stack, stack[0].id, { price: 80 })[0]).toMatchObject({ price: 80, quantity: 1 });
  expect(editLine(stack, stack[0].id, { quantity: 0 })).toEqual([]);
  expect(editLine(stack, 'other', { quantity: 0 })).toEqual(stack);
});

test('another printing brings its own price, and joins the line that already has it', () => {
  const one = changePrinting([lineFromCard(brief, holo)], 'base1-4~holo', first);
  expect(one).toMatchObject([{ id: 'base1-4~first', price: 900, estimate: true, detail: 'Base Set #4 · 1st Edition' }]);
  const two = addLines(one, [lineFromCard(brief, holo), lineFromCard(brief, holo)]);
  expect(changePrinting(two, 'base1-4~holo', first)).toMatchObject([{ id: 'base1-4~first', quantity: 3 }]);
});

test('scanned cards come from the collection when they’re in it', () => {
  const card = { ...brief, prices: { variants: [holo, first] } };
  const entries = [
    { status: 'saved', itemId: 'i1', card: brief, copies: 2 },
    { status: 'saved', itemId: 'gone', card, variant: 'first', copies: 1 },
    { status: 'looked', card, variant: 'holo', copies: 1 },
    { status: 'saved', itemId: 'i1', card: brief, copies: 1 },
    { status: 'check', card },
    { status: 'working' },
  ];
  const named = entries.map((e, i) => ({ ...e, scans: [`s${i}`] }));
  expect(unusedScans(scannedCards(named, [item])).map((l) => [l.id, l.quantity, l.price])).toEqual([['mine~i1', 3, 4], ['base1-4~first', 1, 900], ['base1-4~holo', 1, 100]]);
});

test('scanned cards already in the list aren’t offered again', () => {
  const left = (cards, used) => unusedScans(cards, used).map((l) => [l.id, l.quantity]);
  const card = (id, quantity, ...scans) => ({ scans, line: { id, quantity } });
  const before = [card('a', 1, 's1'), card('b', 2, 's2')];
  expect(left(before)).toEqual([['a', 1], ['b', 2]]);
  const used = usedScans(before);
  expect(left(before, used)).toEqual([]);
  // Then another copy of one, and a card that's new.
  const later = [card('a', 1, 's1'), card('b', 3, 's2', 's3'), card('c', 1, 's4')];
  expect(left(later, used)).toEqual([['b', 1], ['c', 1]]);
  expect(left(later, usedScans(later))).toEqual([]);
  // The same cards scanned again are more of them.
  expect(left([card('a', 1, 's5'), card('b', 2, 's6')], used)).toEqual([['a', 1], ['b', 2]]);
});

test('a scanned card whose printing is picked later isn’t counted twice', () => {
  const card = { ...brief, prices: { variants: [holo, first] } };
  const entry = (variant, choice) => [{ status: 'looked', scans: ['s1'], card, variant, choice, copies: 1 }];
  const [before, after] = [scannedCards(entry('holo', true), []), scannedCards(entry('first', false), [])];
  const show = { ...EMPTY_SHOW, stack: addLines([], unusedScans(before)), scans: { stack: usedScans(before) } };
  expect(show.stack).toMatchObject([{ id: 'base1-4~holo', choice: true }]);
  expect(followScans(show, before)).toBeNull();
  expect(unusedScans(after, show.scans.stack)).toEqual([]);
  const next = { ...show, ...followScans(show, after) };
  expect(next.stack).toMatchObject([{ id: 'base1-4~first', price: 900, quantity: 1 }]);
  expect(unusedScans(after, next.scans.stack)).toEqual([]);
  expect(followScans(next, after)).toBeNull();
  // Said to be right, it's no longer in question; and a price that was typed stays.
  expect(followScans(show, scannedCards(entry('holo', false), [])).stack).toMatchObject([{ id: 'base1-4~holo', choice: false }]);
  const typed = { ...show, stack: editLine(show.stack, 'base1-4~holo', { price: 70, typed: true }) };
  expect({ ...typed, ...followScans(typed, after) }.stack).toMatchObject([{ id: 'base1-4~holo', price: 70 }]);
});

test('a card whose printings differ in price says so until one is picked', () => {
  const [line] = [lineFromSearch(brief, [holo, { ...first, firstEdition: true }])];
  expect(line).toMatchObject({ id: 'base1-4~holo', choice: true });
  expect(changePrinting([line], line.id, holo)).toMatchObject([{ id: 'base1-4~holo', choice: false }]);
  expect(lineFromSearch(brief, [holo]).choice).toBeUndefined();
});

test('a trade says who owes what', () => {
  const trade = (patch) => tradeSummary({ ...EMPTY_SHOW, ...patch });
  const worth = (price) => [{ price, quantity: 1 }];
  expect(trade({})).toMatchObject({ empty: true, text: 'Add cards or cash' });
  expect(trade({ give: worth(64), get: worth(50) }).text).toBe('They owe you $14.00');
  expect(trade({ give: worth(50), get: worth(1300) }).text).toBe('You owe them $1,250.00');
  expect(trade({ give: worth(50), get: worth(50.5) })).toMatchObject({ even: true, text: 'It’s an even trade' });
  // Cash counts in full; only the cards are valued at a percentage.
  expect(trade({ give: worth(100), givePercent: 80, get: [], getCash: 60 })).toMatchObject({ give: 80, get: 60, text: 'They owe you $20.00' });
  expect(trade({ give: [{ price: null, quantity: 2 }], get: worth(5) }).unpriced).toBe(2);
});

test('amounts as people type them', () => {
  expect(['$1,250.50', ' 25 ', '70%', '0', '1.239'].map((t) => parseAmount(t))).toEqual([1250.5, 25, 70, 0, 1.24]);
  expect(['', 'abc', '-5', '1.2.3'].map((t) => parseAmount(t))).toEqual([null, null, null, null]);
  expect(parseAmount('250', 200)).toBeNull();
});

const group = { cards: 6, value: 120, items: [{ item, reason: 'Worth $4.00.' }, { item: { ...item, name: '=HYPERLINK("x")', variantLabel: 'Holo, "big"', condition: 'NM', price: null, priceEstimate: false, quantity: 1 }, reason: 'No price' }] };

test('a list to paste', () => {
  expect(listText(group)).toBe('5 × Pikachu (Base Set #58, Unlimited, Lightly Played): About $4.00 each\n=HYPERLINK("x") (Base Set #58, Holo, "big"): No price\n\n6 cards, $120.00 in total');
});

test('a spreadsheet, with nothing in it that runs', () => {
  const [head, one, two] = listCsv(group).replace('﻿', '').split('\r\n');
  expect(head).toBe('name,set,number,variant,condition,grade,quantity,price,suggestion');
  expect(one).toContain('Pikachu,Base Set,58,Unlimited,LP,,5,4,');
  expect(two).toContain('\'=HYPERLINK');
  expect(two).toContain('"Holo, ""big"""');
});
