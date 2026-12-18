import { beforeEach, expect, test, vi } from 'vitest';

vi.mock('expo-constants', () => ({ default: {} }));
const file = (lang) => ({
  v: 'x',
  lang,
  built: '2026-12-06T00:00:00Z',
  rarities: ['Rare'],
  sets: [{ id: lang === 'ja' ? 'jp-g1' : 'base1', name: 'Base Set', code: 'BS', codes: [], series: 'Base', serie: 'base', total: 102, totalAll: 102, released: '1999-01-09', counts: {} }],
  cards: [[0, '4', 'Charizard', 0, lang === 'ja' ? 2 : 1, 77]],
});
let catalogue;
let api;
beforeEach(async () => {
  vi.resetModules();
  api = (await import('../src/api.js')).api;
  catalogue = await import('../src/catalogue.js');
});

test('loads each language once', async () => {
  const fetch = vi.fn(async (url) => Response.json(file(/-ja/.test(url) ? 'ja' : 'en')));
  vi.stubGlobal('fetch', fetch);
  const [a, b] = await Promise.all([catalogue.loadCatalogue('en'), catalogue.loadCatalogue('en')]);
  expect(a).toBe(b);
  expect((await catalogue.loadCatalogue('en')).index).toBe(a.index);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect((await catalogue.loadCatalogue('ja')).catalogue.lang).toBe('ja');
  expect(fetch.mock.calls.map(([url]) => url.match(/\/data\/[^?]*/)[0])).toEqual(['/data/catalogue-en.json', '/data/catalogue-ja.json']);
  // The list's version is in its address, so a new list is never served from an old cache.
  expect(fetch.mock.calls.map(([url]) => /\?v=\w{10}$/.test(url))).toEqual([true, true]);
});

test('fails with a message to show, and can be tried again', async () => {
  vi.stubGlobal('fetch', async () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }));
  await expect(catalogue.loadCatalogue('en')).rejects.toThrow('The card list couldn’t be loaded');
  vi.stubGlobal('fetch', async () => new Response('', { status: 500 }));
  await expect(catalogue.loadCatalogue('en')).rejects.toThrow('The card list couldn’t be loaded');
  vi.stubGlobal('fetch', async () => Response.json(file('en')));
  expect((await catalogue.loadCatalogue('en')).catalogue.sets).toHaveLength(1);
});

test('finds a card by id, asking the server about ones the catalogue lacks', async () => {
  vi.stubGlobal('fetch', async (url) => Response.json(file(/-ja/.test(url) ? 'ja' : 'en')));
  const ask = vi.spyOn(api, 'card');
  expect(await catalogue.briefById('base1-4')).toMatchObject({ name: 'Charizard', setName: 'Base Set' });
  expect(await catalogue.briefById('jp-77')).toMatchObject({ id: 'jp-77', lang: 'ja' });
  expect(await catalogue.briefById(null)).toBe(null);
  expect(ask).not.toHaveBeenCalled();
  ask.mockResolvedValueOnce({ id: 'new-1', lang: 'en', name: 'Newmon', number: '1', rarity: null, image: 'big', imageSmall: 'small', set: { id: 'new', name: 'New', total: 9 } });
  expect(await catalogue.briefById('new-1')).toEqual({ id: 'new-1', lang: 'en', name: 'Newmon', number: '1', setId: 'new', setName: 'New', setTotal: 9, image: 'small', rarity: null });
  ask.mockRejectedValueOnce(Object.assign(new Error('Card not found.'), { status: 404 }));
  expect(await catalogue.briefById('new-2')).toBe(null);
});

test('rejects when neither the catalogue nor the server can be reached', async () => {
  vi.stubGlobal('fetch', async () => {
    throw new TypeError('Failed to fetch');
  });
  vi.spyOn(api, 'card').mockRejectedValue(Object.assign(new Error('You’re offline.'), { status: 0 }));
  await expect(catalogue.briefById('base1-4')).rejects.toThrow('You’re offline.');
});
