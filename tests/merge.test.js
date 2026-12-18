import { describe, expect, test } from 'vitest';
import { addCopies, editRecord, mergeMeta, mergeRecords, quantityOf, removeCopies } from '../shared/merge.js';

// A small seeded random generator, so a failure can be repeated.
function random(seed) {
  let s = seed;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { below: (n) => Math.floor(next() * n), pick: (list) => list[Math.floor(next() * list.length)] };
}

const DEVICES = ['phone', 'tablet', 'laptop'];
const blank = () => ({ id: 'a', fields: { name: 'Pikachu' }, updatedAt: 0, priceAt: 0, counts: {} });

// What the counters must agree with: every copy ever added is a token owned by the device that
// added it, and removing takes away tokens that device can see.
const tokensOf = (record) => Object.entries(record.counts).flatMap(([d, { n, v }]) => Array.from({ length: n }, (_, i) => `${d}:${(v - n) / 2 + i}`));

function simulate(seed) {
  const r = random(seed);
  const state = Object.fromEntries(DEVICES.map((d) => [d, blank()]));
  const everAdded = new Set();
  const everRemoved = new Set();
  let server = null;
  for (let step = 0; step < 60; step++) {
    const d = r.pick(DEVICES);
    const before = tokensOf(state[d]);
    const kind = r.below(6);
    if (kind === 0) state[d] = addCopies(state[d], d, 1 + r.below(3));
    if (kind === 1) state[d] = removeCopies(state[d], d, 1 + r.below(3));
    if (kind === 2 && r.below(2)) state[d] = editRecord(state[d], { [r.pick(['note', 'paid'])]: r.pick([null, 'x', r.below(5)]) }, r.below(20));
    else if (kind === 2) state[d] = { ...state[d], updatedAt: r.below(20), fields: { ...state[d].fields, note: `n${r.below(5)}` } };
    if (kind === 3) state[d] = { ...state[d], priceAt: r.below(20), fields: { ...state[d].fields, marketPrice: r.below(9), variant: `v${r.below(3)}` } };
    const after = new Set(tokensOf(state[d]));
    after.forEach((t) => before.includes(t) || everAdded.add(t));
    before.forEach((t) => after.has(t) || everRemoved.add(t));
    if (kind === 4) state[d] = server = mergeRecords(state[d], server);
    if (kind === 5) state[d] = mergeRecords(state[d], state[r.pick(DEVICES)]);
  }
  return { r, state, expected: [...everAdded].filter((t) => !everRemoved.has(t)) };
}

describe('mergeRecords', () => {
  test('three devices always end up the same, and no copy is lost or invented', () => {
    for (let seed = 1; seed <= 1500; seed++) {
      const { r, state, expected } = simulate(seed);
      // Sync in two different random orders.
      const orders = [0, 1].map(() => [...DEVICES].sort(() => r.below(3) - 1));
      const [one, two] = orders.map((o) => o.map((d) => state[d]).reduce((a, b) => mergeRecords(a, b)));
      expect(one, `seed ${seed}`).toEqual(two);
      expect(tokensOf(one).sort(), `seed ${seed}`).toEqual(expected.sort());
      expect(quantityOf(one)).toBe(expected.length);
    }
  });

  test('is commutative, associative and idempotent', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const { state } = simulate(seed);
      const [a, b, c] = DEVICES.map((d) => state[d]);
      expect(mergeRecords(a, b)).toEqual(mergeRecords(b, a));
      expect(mergeRecords(mergeRecords(a, b), c)).toEqual(mergeRecords(a, mergeRecords(b, c)));
      expect(mergeRecords(mergeRecords(a, b), b)).toEqual(mergeRecords(a, b));
    }
  });

  test('a copy added elsewhere survives two devices both deleting the card', () => {
    const shared = addCopies(blank(), 'phone', 1);
    const phone = removeCopies(shared, 'phone', 1);
    const tablet = removeCopies(shared, 'tablet', 1);
    const laptop = addCopies(shared, 'laptop', 1);
    expect(quantityOf(mergeRecords(mergeRecords(phone, tablet), laptop))).toBe(1);
  });

  test('a price update and an edit made at the same time are both kept', () => {
    const base = { ...blank(), fields: { name: 'Pikachu', note: '', marketPrice: 1 }, updatedAt: 1, priceAt: 1 };
    const edited = { ...base, fields: { ...base.fields, note: 'mint' }, updatedAt: 5 };
    const priced = { ...base, fields: { ...base.fields, marketPrice: 2 }, priceAt: 9 };
    expect(mergeRecords(edited, priced).fields).toEqual({ name: 'Pikachu', note: 'mint', marketPrice: 2 });
  });

  test('copes with a missing side and damaged counts', () => {
    expect(mergeRecords(null, blank())).toEqual(blank());
    const bad = { ...blank(), counts: { phone: { n: 'x', v: null }, tablet: null } };
    expect(quantityOf(mergeRecords(bad, addCopies(blank(), 'phone', 2)))).toBe(2);
  });
});

test('mergeMeta keeps the later value, whichever side it is on', () => {
  const [a, b] = [{ value: 'x', updatedAt: 1 }, { value: 'y', updatedAt: 2 }];
  expect(mergeMeta(a, b)).toEqual(b);
  expect(mergeMeta(b, a)).toEqual(b);
  expect(mergeMeta({ value: 'x', updatedAt: 2 }, b)).toEqual(mergeMeta(b, { value: 'x', updatedAt: 2 }));
});
