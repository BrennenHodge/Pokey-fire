// A scanning session, from photo to collection, with everything around it made up.
import { describe, expect, it, vi } from 'vitest';
import { createPipeline, pickVariant, readingText } from '../src/scan/pipeline.js';
import { countText, foreignText, queueCounts, queueOf, trayOf, trayTotals, waitingText } from '../src/scan/summary.js';

const variant = (key, price, extra = {}) => ({ key, label: key, finish: key, firstEdition: false, stamped: false, shadowless: false, price, ...extra });
const makeCard = (id, variants = [variant('holofoil', 5)], extra = {}) => ({ id, name: `Card ${id}`, number: id, prices: { variants }, ...extra });
const A = makeCard('a');
const B = makeCard('b', [variant('normal', 1)]);
const TWO = makeCard('two', [variant('normal', 1), variant('reverse-holofoil', 9)]);
const OLD = makeCard('old', [variant('unl', 90, { finish: 'holofoil' }), variant('1st', 900, { finish: 'holofoil', firstEdition: true })]);
const sure = (card) => ({ status: 'sure', reason: null, reading: { name: card.name }, matches: [card] });
const fail = (code, retryAfter) => Object.assign(new Error(code), { code, retryAfter });
const settle = async () => {
  for (let i = 0; i < 40; i++) await null;
};

function setup({ identify = async () => sure(A), recognizer = { ready: false }, options = {}, queue = [], ...rest } = {}) {
  let items = new Map(); // "card/variant" -> the item
  let full = false;
  let pipeline;
  const change = (id, quantity, fields) => {
    items = new Map(items);
    if (quantity) items.set(id, { id, needsCheck: false, ...items.get(id), ...fields, quantity });
    else items.delete(id);
  };
  const tell = () => pipeline?.follow([...items.values()]);
  const copies = (id) => items.get(id)?.quantity ?? 0;
  const itemOf = (card, key) => ({ cardId: card.id, name: card.name, variant: key, addedAt: ++added });
  let added = 0;
  const collection = {
    addCard: vi.fn(async (card, key, { quantity = 1, needsCheck = false } = {}) => {
      await null;
      if (full) throw new Error('There’s no room left on this device.');
      const id = `${card.id}/${key}`;
      change(id, copies(id) + quantity, items.has(id) ? {} : { ...itemOf(card, key), needsCheck });
      tell();
      return {
        itemId: id,
        undo: async () => {
          change(id, copies(id) - quantity);
          tell();
        },
      };
    }),
    replaceCard: vi.fn(async (from, card, key) => {
      await null;
      const { quantity, addedAt } = items.get(from);
      const id = `${card.id}/${key}`;
      if (id === from) change(id, quantity, { needsCheck: false });
      else {
        change(from, 0);
        change(id, copies(id) + quantity, items.has(id) ? {} : { ...itemOf(card, key), addedAt });
      }
      tell();
      return { itemId: id };
    }),
    setQuantity: vi.fn(async (id, n) => {
      await null;
      const before = items.get(id);
      change(id, n);
      tell();
      return {
        undo: async () => {
          change(id, copies(id) + before.quantity - n, before);
          tell();
        },
      };
    }),
    updateItem: vi.fn(async (id, patch) => {
      change(id, copies(id), patch);
      tell();
    }),
  };
  let kept = [...queue];
  let numbered = queue.length;
  const scanQueue = {
    list: () => kept,
    add: async ({ image, lang }) => {
      const id = `q${++numbered}`;
      kept = [...kept, { id, image, lang, status: 'waiting' }];
      return id;
    },
    update: async (id, patch) => {
      kept = kept.map((k) => (k.id === id ? { ...k, ...patch } : k));
    },
    remove: async (id) => {
      kept = kept.filter((k) => k.id !== id);
    },
  };
  const world = { online: true, options };
  const api = { identify: vi.fn(identify), card: vi.fn(async (id) => [A, B, TWO, OLD].find((c) => c.id === id) ?? Promise.reject(fail('offline'))) };
  const onSaved = vi.fn();
  pipeline = createPipeline({ recognizer, api, collection, scanQueue, options: () => world.options, isOnline: () => world.online, onSaved, ...rest });
  return {
    world,
    api,
    collection,
    scanQueue,
    pipeline,
    onSaved,
    owned: () => Object.fromEntries([...items.values()].map((i) => [i.id, i.quantity])),
    item: (id) => items.get(id),
    fillUp: (on = true) => {
      full = on;
    },
    entries: () => pipeline.get().entries,
    first: () => pipeline.get().entries[0],
    news: () => pipeline.get().news,
  };
}
const shot = (image = 'photo', extra) => ({ image, thumb: `small ${image}`, ...extra });

describe('a photo of a card', () => {
  it('is saved straight away when the server is sure', async () => {
    const s = setup();
    const done = s.pipeline.add(shot());
    expect(s.first()).toMatchObject({ status: 'working', thumb: 'small photo' });
    await done;
    expect(s.first()).toMatchObject({ status: 'saved', itemId: 'a/holofoil', copies: 1, choice: false });
    expect(s.owned()).toEqual({ 'a/holofoil': 1 });
    expect(s.news().kind).toBe('saved');
    expect(s.onSaved).toHaveBeenCalledTimes(1);
    expect(s.scanQueue.list()).toEqual([]);
  });

  it('may still be being encoded when it’s added', async () => {
    const s = setup();
    await s.pipeline.add(shot(Promise.resolve('late')));
    expect(s.api.identify).toHaveBeenCalledWith('late', expect.objectContaining({ lang: 'en' }));
    const bad = setup();
    await bad.pipeline.add(shot(Promise.reject(new Error('no picture'))));
    expect(bad.first()).toMatchObject({ status: 'none', reason: 'unreadable' });
  });

  it('is saved as the cheapest printing when the printings differ, and asks', async () => {
    const s = setup({ identify: async () => sure(TWO) });
    await s.pipeline.add(shot());
    expect(s.first()).toMatchObject({ status: 'saved', variant: 'normal', choice: true });
    expect(s.news().kind).toBe('choice');
    await s.pipeline.setVariant(s.first().id, 'reverse-holofoil');
    expect(s.first()).toMatchObject({ variant: 'reverse-holofoil', choice: false, copies: 1 });
    expect(s.owned()).toEqual({ 'two/reverse-holofoil': 1 });
  });

  it('doesn’t ask when the owner has locked the version', async () => {
    const s = setup({ identify: async () => sure(TWO), options: { finish: 'reverse-holofoil' } });
    await s.pipeline.add(shot());
    expect(s.first()).toMatchObject({ variant: 'reverse-holofoil', choice: false });
    expect(pickVariant(A, 'reverse-holofoil').key).toBe('holofoil'); // it doesn't come in that
    // Unless it comes in that more than once.
    expect(pickVariant(OLD, 'holofoil')).toEqual({ key: 'unl', choice: true });
    expect(pickVariant({ ...OLD, suggestedVariant: '1st' }, 'holofoil').key).toBe('1st');
    expect(pickVariant(TWO, 'reverse-holofoil')).toEqual({ key: 'reverse-holofoil', choice: false });
  });

  it('is marked in the collection until the owner says which printing it is', async () => {
    const s = setup({ identify: async () => sure(TWO) });
    await s.pipeline.add(shot());
    expect(s.item('two/normal').needsCheck).toBe(true);
    await s.pipeline.setVariant(s.first().id, 'normal');
    expect(s.item('two/normal').needsCheck).toBe(false);
    expect(s.first().choice).toBe(false);
    // A copy that joins others is in doubt too.
    await s.pipeline.add(shot());
    expect(s.item('two/normal')).toMatchObject({ quantity: 2, needsCheck: true });
    await s.pipeline.setVariant(s.first().id, 'reverse-holofoil');
    expect(s.item('two/normal')).toMatchObject({ quantity: 1, needsCheck: false });
    expect(s.item('two/reverse-holofoil')).toMatchObject({ quantity: 1, needsCheck: false });
  });

  it('asks about the printing of a card picked instead', async () => {
    const s = setup();
    await s.pipeline.add(shot());
    await s.pipeline.choose(s.first().id, { id: 'two' });
    expect(s.first()).toMatchObject({ card: { id: 'two' }, variant: 'normal', choice: true });
    expect(s.item('two/normal').needsCheck).toBe(true);
  });

  it('gets its price, and the question, once its details can be fetched', async () => {
    const s = setup({ recognizer: { ready: true, identify: async () => ({ status: 'sure', best: { cardId: 'two' }, candidates: [] }) }, briefById: async (id) => ({ id, name: 'From the catalogue' }) });
    s.api.card.mockRejectedValueOnce(fail('timeout'));
    await s.pipeline.add(shot());
    expect(s.first()).toMatchObject({ status: 'saved', variant: null });
    expect(s.item('two/null').needsCheck).toBe(true);
    await s.pipeline.drain();
    expect(s.first()).toMatchObject({ variant: 'normal', choice: true, itemId: 'two/normal' });
    expect(s.owned()).toEqual({ 'two/normal': 1 });
  });

  it('waits for the owner when there are several it could be', async () => {
    const s = setup({ identify: async () => ({ status: 'check', reason: 'several', reading: { name: 'Card' }, matches: [A, B, TWO, makeCard('d'), makeCard('e'), makeCard('f')] }) });
    await s.pipeline.add(shot());
    expect(s.first()).toMatchObject({ status: 'check' });
    expect(s.first().matches).toHaveLength(5);
    expect(s.owned()).toEqual({});
    expect(s.scanQueue.list()).toMatchObject([{ status: 'check', reading: { name: 'Card' } }]);
    await s.pipeline.choose(s.first().id, B);
    expect(s.first()).toMatchObject({ status: 'saved', itemId: 'b/normal' });
    expect(s.scanQueue.list()).toEqual([]);
  });

  it('is kept for the owner when nothing is found', async () => {
    const s = setup({ identify: async () => ({ status: 'none', reason: 'no-match', reading: { name: 'Mew' }, matches: [] }) });
    await s.pipeline.add(shot());
    expect(s.first()).toMatchObject({ status: 'none', reading: { name: 'Mew' } });
    expect(s.scanQueue.list()).toMatchObject([{ status: 'none' }]);
    await s.pipeline.discard(s.first().id);
    expect(s.entries()).toEqual([]);
    expect(s.scanQueue.list()).toEqual([]);
  });

  it('is only looked up when adding is off', async () => {
    const s = setup({ options: { autoAdd: false } });
    await s.pipeline.add(shot());
    expect(s.first()).toMatchObject({ status: 'looked', card: { id: 'a' }, variant: 'holofoil', copies: 1 });
    expect(s.news().kind).toBe('looked');
    expect(s.owned()).toEqual({});
    expect(s.scanQueue.list()).toEqual([]);
    await s.pipeline.add(shot());
    expect(s.entries()).toMatchObject([{ status: 'looked', copies: 2 }]);
    await s.pipeline.undo(s.first().id);
    await s.pipeline.keep(s.first().id);
    expect(s.first()).toMatchObject({ status: 'saved', itemId: 'a/holofoil' });
    expect(s.owned()).toEqual({ 'a/holofoil': 1 });
  });

  it('is only looked up when the owner says which it is, too', async () => {
    const s = setup({ options: { autoAdd: false }, identify: async () => ({ status: 'check', matches: [A, TWO] }) });
    await s.pipeline.add(shot());
    await s.pipeline.choose(s.first().id, TWO);
    expect(s.first()).toMatchObject({ status: 'looked', choice: true });
    await s.pipeline.setVariant(s.first().id, 'reverse-holofoil');
    expect(s.first()).toMatchObject({ status: 'looked', variant: 'reverse-holofoil', choice: false });
    expect(s.owned()).toEqual({});
    expect(s.scanQueue.list()).toEqual([]);
    await s.pipeline.remove(s.first().id);
    expect(s.entries()).toEqual([]);
  });

  it('that isn’t in English is never taken for the English card', async () => {
    const english = { ready: true, identify: async () => ({ status: 'check', reason: 'unclear', best: { cardId: 'a' }, english: true, candidates: [{ cardId: 'a' }] }) };
    const answer = (reason, lang) => setup({ recognizer: english, briefById: async (id) => ({ id }), identify: async () => ({ status: 'none', reason, reading: { name: 'Salamèche', lang }, matches: [] }) });
    for (const [reason, lang] of [['language', 'fr'], ['no-match', 'ja'], ['number', 'ja']]) {
      const s = answer(reason, lang);
      await s.pipeline.add(shot());
      expect(s.first()).toMatchObject({ status: 'none', reason, matches: [] });
    }
    const s = answer('no-match', 'en');
    await s.pipeline.add(shot());
    expect(s.first()).toMatchObject({ status: 'check', matches: [{ id: 'a' }] });
  });

  it('says so when the device won’t save it, and can try again', async () => {
    const s = setup();
    s.fillUp();
    await s.pipeline.add(shot());
    expect(s.first()).toMatchObject({ status: 'unsaved', message: expect.stringContaining('no room') });
    s.pipeline.clear();
    expect(s.entries()).toHaveLength(1);
    s.fillUp(false);
    await s.pipeline.retrySave(s.first().id);
    expect(s.first()).toMatchObject({ status: 'saved' });
  });

  it('comes back out if it’s removed while it’s being saved', async () => {
    let answer;
    const s = setup({ identify: () => new Promise((r) => (answer = r)) });
    const done = s.pipeline.add(shot());
    await settle();
    await s.pipeline.remove(s.first().id);
    answer(sure(A));
    await done;
    expect(s.entries()).toEqual([]);
    expect(s.owned()).toEqual({});
  });
});

describe('several copies', () => {
  it('stack up on one tile, newest first, and come off one at a time', async () => {
    const cards = [A, B, A];
    const s = setup({ identify: async () => sure(cards.shift()) });
    for (let i = 0; i < 3; i++) await s.pipeline.add(shot());
    expect(s.entries().map((e) => [e.itemId, e.copies])).toEqual([['a/holofoil', 2], ['b/normal', 1]]);
    expect(s.owned()).toEqual({ 'a/holofoil': 2, 'b/normal': 1 });
    await s.pipeline.undo(s.first().id);
    expect(s.first().copies).toBe(1);
    await s.pipeline.setCopies(s.first().id, 4);
    expect(s.owned()['a/holofoil']).toBe(4);
    await s.pipeline.setCopies(s.first().id, 2);
    expect(s.owned()['a/holofoil']).toBe(2);
    const restore = await s.pipeline.remove(s.first().id);
    expect(s.owned()).toEqual({ 'b/normal': 1 });
    await restore();
    expect(s.owned()).toEqual({ 'a/holofoil': 2, 'b/normal': 1 });
  });

  it('leave copies from before the session alone', async () => {
    const s = setup({ identify: async () => sure(TWO) });
    await s.collection.addCard(TWO, 'normal');
    await s.pipeline.add(shot());
    await s.pipeline.setVariant(s.first().id, 'reverse-holofoil');
    expect(s.owned()).toEqual({ 'two/normal': 1, 'two/reverse-holofoil': 1 });
    await s.pipeline.choose(s.first().id, B);
    expect(s.owned()).toEqual({ 'two/normal': 1, 'b/normal': 1 });
    await s.pipeline.remove(s.first().id);
    expect(s.owned()).toEqual({ 'two/normal': 1 });
  });

  it('join up when a fix makes two tiles the same card', async () => {
    const cards = [A, B];
    const s = setup({ identify: async () => sure(cards.shift()) });
    await s.pipeline.add(shot());
    await s.pipeline.add(shot());
    await s.pipeline.choose(s.first().id, A);
    expect(s.entries()).toHaveLength(1);
    expect(s.first()).toMatchObject({ itemId: 'a/holofoil', copies: 2 });
    await s.pipeline.remove(s.first().id);
    expect(s.owned()).toEqual({});
  });
});

describe('copies in different printings', () => {
  it('are asked about, and changed, one by one', async () => {
    const s = setup({ identify: async () => sure(TWO) });
    await s.pipeline.add(shot(1));
    await s.pipeline.add(shot(2));
    expect(s.entries().map((e) => [e.choice, e.copies])).toEqual([[true, 1], [true, 1]]);
    await s.pipeline.setVariant(s.first().id, 'reverse-holofoil');
    expect(s.owned()).toEqual({ 'two/normal': 1, 'two/reverse-holofoil': 1 });
    await s.pipeline.setVariant(s.entries()[1].id, 'normal');
    expect(s.entries().map((e) => e.itemId)).toEqual(['two/reverse-holofoil', 'two/normal']);
    // Having said it once doesn't answer for the next copy.
    await s.pipeline.add(shot(3));
    expect(s.first()).toMatchObject({ choice: true });
    await s.pipeline.setVariant(s.first().id, 'normal');
    expect(s.entries().map((e) => [e.itemId, e.copies])).toEqual([['two/normal', 2], ['two/reverse-holofoil', 1]]);
  });

  it('aren’t added twice by tapping twice', async () => {
    const s = setup({ identify: async () => sure(TWO) });
    await s.pipeline.add(shot());
    const { id } = s.first();
    await Promise.all([s.pipeline.setVariant(id, 'reverse-holofoil'), s.pipeline.setVariant(id, 'reverse-holofoil')]);
    expect(s.owned()).toEqual({ 'two/reverse-holofoil': 1 });
    await Promise.all([s.pipeline.setVariant(id, 'normal'), s.pipeline.setVariant(id, 'reverse-holofoil'), s.pipeline.choose(id, B), s.pipeline.choose(id, A)]);
    expect(Object.values(s.owned())).toEqual([1]);
    const removed = await Promise.all([s.pipeline.remove(id), s.pipeline.remove(id)]);
    expect(removed.map(Boolean)).toEqual([true, false]);
    expect(s.owned()).toEqual({});
  });
});

describe('a card changed on its own page', () => {
  it('is followed to its new printing', async () => {
    const s = setup({ identify: async () => sure(TWO) });
    await s.pipeline.add(shot());
    const { id } = s.first();
    await s.collection.replaceCard('two/normal', TWO, 'reverse-holofoil');
    expect(s.first()).toMatchObject({ id, itemId: 'two/reverse-holofoil', variant: 'reverse-holofoil', choice: false });
    await s.pipeline.setVariant(id, 'reverse-holofoil');
    expect(s.owned()).toEqual({ 'two/reverse-holofoil': 1 });
    await s.pipeline.remove(id);
    expect(s.owned()).toEqual({});
  });

  it('is followed when it becomes another card, or is said to be right', async () => {
    const s = setup({ identify: async () => sure(TWO) });
    await s.pipeline.add(shot());
    await s.collection.updateItem('two/normal', { needsCheck: false });
    expect(s.first().choice).toBe(false);
    await s.collection.replaceCard('two/normal', B, 'normal');
    expect(s.first()).toMatchObject({ itemId: 'b/normal', card: { id: 'b', name: 'Card b' } });
  });

  it('leaves the tray when it’s removed, and can be scanned again', async () => {
    const s = setup();
    const auto = () => s.pipeline.add(shot('photo', { auto: true }));
    await auto();
    await s.collection.setQuantity('a/holofoil', 0);
    expect(s.entries()).toEqual([]);
    expect(s.news()).toBeNull();
    await auto();
    expect(s.owned()).toEqual({ 'a/holofoil': 1 });
    expect(s.news().kind).toBe('saved');
  });

  it('loses copies in the tray as it does there, so undo takes one of the rest', async () => {
    const s = setup();
    await s.collection.addCard(A, 'holofoil');
    for (let i = 0; i < 3; i++) await s.pipeline.add(shot());
    const { id } = s.first();
    await s.collection.setQuantity('a/holofoil', 3); // the one from before isn't in the tray
    expect(s.first()).toMatchObject({ id, copies: 3 });
    await s.collection.setQuantity('a/holofoil', 2);
    expect(s.first()).toMatchObject({ id, copies: 2 });
    await s.pipeline.undo(id);
    expect(s.owned()).toEqual({ 'a/holofoil': 1 });
    expect(s.first()).toMatchObject({ id, copies: 1 });
  });

  it('says nothing was removed when it had already gone', async () => {
    const s = setup();
    s.pipeline.restore({ entries: [{ status: 'saved', card: A, variant: 'holofoil', itemId: 'a/holofoil', copies: 1 }] });
    await expect(s.pipeline.setVariant(s.first().id, 'normal')).rejects.toThrow('isn’t in your collection');
    await s.pipeline.undo(s.first().id);
    expect(s.owned()).toEqual({});
  });
});

describe('the same card again', () => {
  it('isn’t added by looking away and back', async () => {
    const cards = [A, A, A, B, A];
    const s = setup({ identify: async () => sure(cards.shift()) });
    const auto = () => s.pipeline.add(shot('photo', { auto: true }));
    await auto();
    const { id } = s.first();
    await auto();
    await auto();
    expect(s.owned()).toEqual({ 'a/holofoil': 1 });
    expect(s.news()).toMatchObject({ id, kind: 'again' });
    await s.pipeline.another(id);
    expect(s.owned()).toEqual({ 'a/holofoil': 2 });
    await auto();
    await auto();
    expect(s.owned()).toEqual({ 'a/holofoil': 3, 'b/normal': 1 });
    expect(s.scanQueue.list()).toEqual([]);
  });

  it('is added when the owner pressed the shutter, or took the last one out', async () => {
    const s = setup();
    await s.pipeline.add(shot('photo', { auto: true }));
    await s.pipeline.add(shot());
    expect(s.owned()).toEqual({ 'a/holofoil': 2 });
    await s.pipeline.remove(s.first().id);
    await s.pipeline.add(shot('photo', { auto: true }));
    expect(s.owned()).toEqual({ 'a/holofoil': 1 });
  });

  it('is noticed whichever is read first', async () => {
    const answers = [];
    const s = setup({ identify: () => new Promise((r) => answers.push(r)) });
    const all = [1, 2].map(() => s.pipeline.add(shot('photo', { auto: true })));
    await settle();
    answers[1](sure(A));
    await settle();
    answers[0](sure(A));
    await Promise.all(all);
    expect(s.owned()).toEqual({ 'a/holofoil': 1 });
    expect(s.entries()).toHaveLength(1);
  });
});

describe('recognising cards on the device', () => {
  const eyes = (answer) => ({ ready: true, identify: vi.fn(async () => answer) });

  it('saves without the server when it’s sure', async () => {
    const s = setup({ recognizer: eyes({ status: 'sure', best: { cardId: 'a' }, candidates: [{ cardId: 'a' }] }) });
    await s.pipeline.add(shot());
    expect(s.api.identify).not.toHaveBeenCalled();
    expect(s.first()).toMatchObject({ status: 'saved', itemId: 'a/holofoil' });
  });

  it('tells the server its best guesses when it isn’t', async () => {
    const s = setup({ recognizer: eyes({ status: 'maybe', best: { cardId: 'b' }, candidates: [{ cardId: 'b' }, { cardId: 'a' }] }) });
    await s.pipeline.add(shot());
    expect(s.api.identify).toHaveBeenCalledWith('photo', { lang: 'en', candidates: ['b', 'a'] });
  });

  it('isn’t used for Japanese cards, and is never in the way', async () => {
    const japanese = eyes({ status: 'sure', best: { cardId: 'b' }, candidates: [] });
    const s = setup({ recognizer: japanese, options: { lang: 'ja' } });
    await s.pipeline.add(shot());
    expect(japanese.identify).not.toHaveBeenCalled();
    const broken = setup({ recognizer: { ready: true, identify: async () => Promise.reject(new Error('worker died')) } });
    await broken.pipeline.add(shot());
    expect(broken.first().status).toBe('saved');
  });

  it('works offline, with the cards this device knows about', async () => {
    const s = setup({ recognizer: eyes({ status: 'sure', best: { cardId: 'z' }, candidates: [] }), briefById: async (id) => ({ id, name: 'From the catalogue' }) });
    s.world.online = false;
    await s.pipeline.add(shot());
    expect(s.first()).toMatchObject({ status: 'saved', card: { name: 'From the catalogue' } });
  });
});

describe('cards from the live camera', () => {
  const live = (card, ref, more) => ({ kind: 'card', auto: true, ref, known: { status: 'sure', best: { cardId: card.id }, candidates: [{ cardId: card.id }] }, image: Promise.resolve(`photo of ${card.id}`), thumb: Promise.resolve(`small ${card.id}`), ...more });

  it('are saved without waiting for their picture, all at once', async () => {
    const s = setup();
    const never = new Promise(() => {});
    await Promise.all([s.pipeline.add(live(A, 1, { image: never, thumb: never })), s.pipeline.add(live(B, 2, { image: never, thumb: never }))]);
    expect(s.api.identify).not.toHaveBeenCalled();
    expect(s.owned()).toEqual({ 'a/holofoil': 1, 'b/normal': 1 });
    expect(s.entries().map((e) => e.marks).sort()).toEqual([[1], [2]]);
  });

  it('are as many copies as it says there are', async () => {
    const s = setup();
    await s.pipeline.add(live(A, 1));
    await s.pipeline.add(live(A, 1));
    expect(s.first()).toMatchObject({ copies: 2, marks: [1], thumb: 'small a' });
  });

  it('go to the server with the best guesses when this device can’t tell', async () => {
    const recognizer = { ready: true, identify: vi.fn() };
    const s = setup({ recognizer });
    await s.pipeline.add(live(A, 1, { kind: 'photo', known: { status: 'check', reason: 'reprint', candidates: [{ cardId: 'b' }, { cardId: 'a' }] } }));
    expect(recognizer.identify).not.toHaveBeenCalled(); // it has had its look
    expect(s.api.identify).toHaveBeenCalledWith('photo of a', { lang: 'en', candidates: ['b', 'a'] });
  });

  it('are mentioned, not added, when they’re seen again', async () => {
    const s = setup();
    await s.pipeline.add(live(A, 1));
    const { id } = s.first();
    expect(s.pipeline.seen(live(A, 1))).toBe(true);
    expect(s.news()).toMatchObject({ id, kind: 'again' });
    // The camera has since forgotten it had seen the card.
    expect(s.pipeline.seen(live(A, 7))).toBe(true);
    expect(s.first().marks).toEqual([1, 7]);
    expect(s.owned()).toEqual({ 'a/holofoil': 1 });
    await s.pipeline.remove(id);
    expect(s.pipeline.seen(live(A, 1))).toBe(false);
  });
});

describe('when the server can’t be asked', () => {
  it('keeps the photo offline and identifies it later', async () => {
    const s = setup();
    s.world.online = false;
    await s.pipeline.add(shot());
    expect(s.first()).toMatchObject({ status: 'waiting' });
    expect(s.scanQueue.list()).toMatchObject([{ status: 'waiting', image: 'photo', thumb: 'small photo' }]);
    await s.pipeline.drain();
    expect(s.api.identify).not.toHaveBeenCalled();
    s.world.online = true;
    await s.pipeline.drain();
    expect(s.entries()).toHaveLength(1);
    expect(s.first()).toMatchObject({ status: 'saved', copies: 1 });
    expect(s.scanQueue.list()).toEqual([]);
  });

  it('picks up photos from last time, but not the ones the owner has to look at', async () => {
    const s = setup({ queue: [{ id: 'q1', image: 'old', lang: 'ja', status: 'waiting' }, { id: 'q2', image: 'x', status: 'check', matches: [A] }] });
    await Promise.all([s.pipeline.drain(), s.pipeline.drain()]);
    expect(s.api.identify).toHaveBeenCalledTimes(1);
    expect(s.api.identify.mock.calls[0]).toEqual(['old', { lang: 'ja', candidates: undefined }]);
    expect(s.scanQueue.list().map((q) => q.id)).toEqual(['q2']);
    await s.pipeline.choose('q2', A);
    expect(s.scanQueue.list()).toEqual([]);
    expect(s.owned()).toEqual({ 'a/holofoil': 2 });
  });

  it('leaves the photos to another tab that’s already on it', async () => {
    const s = setup({ queue: [{ id: 'q1', image: 'old', status: 'waiting' }], exclusive: async () => null });
    await s.pipeline.drain();
    expect(s.api.identify).not.toHaveBeenCalled();
  });

  it('stops asking once the day’s scans are used up', async () => {
    let clock = 0;
    const s = setup({ identify: async () => Promise.reject(fail('device-limit', 3600)), now: () => clock });
    await s.pipeline.add(shot(1));
    await s.pipeline.add(shot(2));
    expect(s.api.identify).toHaveBeenCalledTimes(1);
    expect(s.entries().map((e) => e.status)).toEqual(['waiting', 'waiting']);
    expect(s.pipeline.get().limit).toEqual({ code: 'device-limit', until: 3_600_000 });
    s.api.identify.mockImplementation(async () => sure(A));
    await s.pipeline.drain();
    expect(s.api.identify).toHaveBeenCalledTimes(1);
    clock = 3_600_001;
    await s.pipeline.drain();
    expect(s.first()).toMatchObject({ status: 'saved', copies: 2 });
    expect(s.pipeline.get().limit).toBeNull();
  });

  it('says so when it’s asked to slow down, and carries on afterwards', async () => {
    let clock = 0;
    const s = setup({ identify: async () => Promise.reject(fail('too-fast', 60)), now: () => clock });
    await s.pipeline.add(shot(1));
    await s.pipeline.add(shot(2));
    expect(s.entries().map((e) => e.status)).toEqual(['waiting', 'waiting']);
    expect(s.news().kind).toBe('waiting');
    expect(s.pipeline.get().limit).toEqual({ code: 'too-fast', until: 60_000 });
    s.pipeline.hush();
    clock = 60_001;
    await s.pipeline.drain();
    expect(s.news()).toBeNull(); // once is enough
    clock = 120_002;
    s.api.identify.mockImplementation(async () => sure(A));
    await s.pipeline.drain();
    expect(s.owned()).toEqual({ 'a/holofoil': 2 });
  });

  it('keeps the photo while it’s being read, in case the app is closed', async () => {
    let answer;
    const s = setup({ identify: () => new Promise((r) => (answer = r)) });
    const done = s.pipeline.add(shot());
    await settle();
    expect(s.scanQueue.list()).toMatchObject([{ status: 'waiting', image: 'photo', thumb: 'small photo' }]);
    expect(queueOf(s.scanQueue.list(), s.entries())).toEqual([]);
    await s.pipeline.drain(); // it's already on it
    expect(s.api.identify).toHaveBeenCalledTimes(1);
    const next = setup({ queue: s.scanQueue.list() });
    await next.pipeline.drain();
    expect(next.owned()).toEqual({ 'a/holofoil': 1 });
    expect(next.scanQueue.list()).toEqual([]);
    answer(sure(A));
    await done;
    expect(s.scanQueue.list()).toEqual([]);
  });

  it('leaves a photo to another tab that got to it first', async () => {
    const s = setup({ exclusive: async () => null });
    await s.pipeline.add(shot());
    expect(s.entries()).toEqual([]);
    expect(s.scanQueue.list()).toHaveLength(1);
  });

  it('offers what the device thinks it is', async () => {
    const eyes = (reason) => ({ ready: true, identify: async () => ({ status: 'check', reason, english: reason === 'reprint', best: { cardId: 'a' }, candidates: [{ cardId: 'a' }, { cardId: 'b' }] }) });
    const world = (reason, err) => setup({ recognizer: eyes(reason), briefById: async (id) => ({ id }), identify: async () => Promise.reject(err), wait: async () => {} });
    for (const err of [fail('daily-limit', 3600), fail('offline'), fail('reader-failed'), fail('bad-image')]) {
      const s = world('reprint', err);
      await s.pipeline.add(shot());
      expect(s.first()).toMatchObject({ status: 'check', matches: [{ id: 'a' }, { id: 'b' }] });
      expect(s.scanQueue.list()).toMatchObject([{ status: 'check' }]);
    }
    // It looks like an English card it knows, but doesn't read like one.
    const foreign = world('language', fail('daily-limit', 3600));
    await foreign.pipeline.add(shot());
    expect(foreign.first()).toMatchObject({ status: 'waiting' });
    const unread = world('unclear', fail('reader-failed'));
    await unread.pipeline.add(shot());
    expect(unread.first()).toMatchObject({ status: 'none', matches: [] });
  });

  it('lets the owner say which card a waiting photo is, or throw it away', async () => {
    const s = setup();
    s.world.online = false;
    await s.pipeline.add(shot(1));
    await s.pipeline.add(shot(2));
    await s.pipeline.choose(s.entries()[1].queueId, A);
    expect(s.owned()).toEqual({ 'a/holofoil': 1 });
    const restore = await s.pipeline.discard(s.entries().find((e) => e.status === 'waiting').queueId);
    expect(s.scanQueue.list()).toEqual([]);
    await restore();
    expect(s.scanQueue.list()).toMatchObject([{ status: 'waiting', image: 2, thumb: 'small 2' }]);
  });

  it('forgets a photo thrown away while it was being stored', async () => {
    const s = setup();
    s.world.online = false;
    const { add } = s.scanQueue;
    s.scanQueue.add = async (scan) => {
      await settle();
      return add(scan);
    };
    const done = s.pipeline.add(shot());
    await null;
    await null;
    await s.pipeline.discard(s.first().id);
    await done;
    expect(s.scanQueue.list()).toEqual([]);
  });

  it('drops a photo that another tab has dealt with', async () => {
    const s = setup();
    s.world.online = false;
    await s.pipeline.add(shot());
    await s.scanQueue.remove(s.first().queueId);
    s.pipeline.follow([]);
    expect(s.entries()).toEqual([]);
  });

  it('tries a failing reader twice, then asks the owner', async () => {
    const s = setup({ identify: async () => Promise.reject(fail('reader-failed')), wait: async () => {} });
    await s.pipeline.add(shot());
    expect(s.api.identify).toHaveBeenCalledTimes(2);
    expect(s.first()).toMatchObject({ status: 'none', reason: 'unreadable' });
  });

  it('asks about two cards at a time', async () => {
    const answers = [];
    const s = setup({ identify: () => new Promise((r) => answers.push(r)) });
    const all = [1, 2, 3, 4].map((n) => s.pipeline.add(shot(n)));
    await settle();
    expect(answers).toHaveLength(2);
    answers[0](sure(A));
    await settle();
    expect(answers).toHaveLength(3);
    answers[1](sure(A));
    await settle();
    answers.slice(2).forEach((r) => r(sure(B)));
    await settle();
    answers.slice(2).forEach((r) => r(sure(B)));
    await Promise.all(all);
    expect(s.owned()).toEqual({ 'a/holofoil': 2, 'b/normal': 2 });
  });
});

describe('the end of a session', () => {
  it('clears the tray, keeping the cards and whatever is still being read', async () => {
    let answer;
    const answers = [async () => sure(A), () => new Promise((r) => (answer = r))];
    const s = setup({ identify: () => answers.shift()() });
    await s.pipeline.add(shot());
    const done = s.pipeline.add(shot());
    await settle();
    s.pipeline.clear();
    expect(s.entries().map((e) => e.status)).toEqual(['working']);
    answer(sure(B));
    await done;
    expect(s.owned()).toEqual({ 'a/holofoil': 1, 'b/normal': 1 });
  });
});

describe('after the app was closed', () => {
  it('goes on with the same cards', async () => {
    const s = setup();
    await s.collection.addCard(TWO, 'normal');
    s.pipeline.restore({ entries: [{ status: 'saved', card: { id: 'two', name: 'Card two' }, variant: 'normal', itemId: 'two/normal', copies: 1, choice: true }] });
    const { id } = s.first();
    await s.pipeline.detail(id);
    expect(s.first().card.prices.variants).toHaveLength(2);
    await s.pipeline.setVariant(id, 'reverse-holofoil');
    expect(s.owned()).toEqual({ 'two/reverse-holofoil': 1 });
  });
});

describe('what the tray shows', () => {
  const entry = (extra) => ({ id: 's1', status: 'saved', card: A, itemId: 'i1', variant: 'holofoil', copies: 1, ...extra });
  const item = (extra) => ({ id: 'i1', cardId: 'a', name: 'Pikachu', price: 5, quantity: 3, ...extra });

  it('follows the collection', () => {
    expect(trayOf([entry({ copies: 2 })], [item({ priceEstimate: true })])).toMatchObject([{ name: 'Pikachu', price: 5, estimate: true, copies: 2 }]);
    expect(trayOf([entry()], [])).toEqual([]);
    expect(trayOf([entry({ copies: 2 }), entry({ id: 's2', copies: 2 })], [item()]).map((e) => e.copies)).toEqual([2, 1]);
    expect(trayOf([entry({ status: 'looked', itemId: undefined })], [])).toMatchObject([{ item: null, name: 'Card a', price: 5, label: 'holofoil' }]);
    expect(trayOf([entry({ copies: 3 })], [item({ quantity: 1 })])).toMatchObject([{ copies: 1 }]);
    expect(trayOf([{ id: 's2', status: 'working' }], [])).toMatchObject([{ name: null, item: null }]);
  });

  it('adds up', () => {
    const tray = trayOf([entry({ copies: 2 }), entry({ id: 's2', itemId: 'i2', card: B }), { id: 's3', status: 'check', matches: [A] }], [item(), item({ id: 'i2', cardId: 'b', price: null })]);
    expect(trayTotals(tray)).toEqual({ cards: 3, looked: 0, total: 10, unpriced: 1 });
    expect(trayTotals([])).toEqual({ cards: 0, looked: 0, total: 0, unpriced: 0 });
    expect(trayTotals(trayOf([entry({ status: 'looked', copies: 2 })], []))).toEqual({ cards: 0, looked: 2, total: 10, unpriced: 0 });
    expect([countText({ cards: 1, looked: 0 }), countText({ cards: 4, looked: 3 }), countText({ cards: 0, looked: 2 })]).toEqual(['1 card', '7 cards, 3 not added', '2 cards, not added']);
    expect(queueCounts([{ status: 'waiting' }, { status: 'check' }, { status: 'none' }])).toEqual({ waiting: 1, look: 2 });
  });

  it('says what language a card we can’t price is in', () => {
    expect(foreignText({ status: 'none', reason: 'language', reading: { lang: 'fr' } })).toBe('This looks like a French card');
    expect(foreignText({ status: 'none', reason: 'language', reading: { lang: 'other' } })).toMatch(/isn’t an English/);
    expect(foreignText({ status: 'none', reason: 'no-match', reading: { lang: 'en' } })).toBeNull();
  });

  it('explains why photos are waiting', () => {
    const now = new Date(2026, 11, 6, 20, 0).getTime();
    expect(waitingText({ limit: null, online: false, now })).toMatch(/offline/);
    expect(waitingText({ limit: null, online: true, now })).toMatch(/Trying again/);
    expect(waitingText({ limit: { code: 'device-limit', until: now + 3_600_000 }, online: true, now })).toMatch(/today’s scans\. More at 9:00/);
    expect(waitingText({ limit: { code: 'device-limit', until: now + 8 * 3_600_000 }, online: true, now })).toMatch(/tomorrow at 4:00/);
    expect(waitingText({ limit: { code: 'too-fast', until: now + 60_000 }, online: true, now })).toMatch(/in a minute/);
    expect(waitingText({ limit: { code: 'daily-limit', until: now + 3_600_000 }, online: true, now })).toMatch(/taking a break/);
    expect(waitingText({ limit: { code: 'device-limit', until: now - 1 }, online: true, now })).toMatch(/Trying again/);
  });

  it('searches with what was read', () => {
    expect(readingText({ name: 'Charizard', number: '4', setTotal: 102 })).toBe('Charizard 4/102');
    expect(readingText({ name: 'Charizard' })).toBe('Charizard');
    expect(readingText(null)).toBe('');
  });
});
