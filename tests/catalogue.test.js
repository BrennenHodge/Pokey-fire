import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../server/src/api/cards.js';
import { candidatesFor, forgetAll, getCard, getCards, pricesFor } from '../server/src/catalogue.js';
import { addDay, dayNumber } from '../server/src/prices/history.js';
import { router } from '../server/src/http.js';
import { memoryServices } from '../server/src/services/memory.js';

// The real catalogue; prices and TCGdex are made up.
const files = ['catalogue-en', 'catalogue-ja', 'printings-en'];
const assets = Object.fromEntries(files.map((name) => [`/data/${name}.json`, readFileSync(new URL(`../public/data/${name}.json`, import.meta.url), 'utf8')]));
const ASOF = '2026-12-06T20:05:18.000Z';
// Dipplin: group 23821 (Prismatic Evolutions); Charizard ex 201/165 (Japanese 151) is in its own group.
const JP = 'jp-566544';
const jpGroup = () => {
  const file = JSON.parse(assets['/data/catalogue-ja.json']);
  return file.sets[file.cards.find((c) => c[5] === 566544)[0]].id.replace('jp-g', '');
};

let services;
let tcgdex;
beforeEach(async () => {
  forgetAll();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  services = memoryServices({ assets });
  await services.blobs.put('fx/eur-usd', JSON.stringify({ rate: 1.1, at: Date.now() }));
  const rows = { 610365: { normal: [0.19, 0.01, 0.2, 999], 'reverse-holofoil': [0.22, 0.05, 0.25, 999] }, 610544: { holofoil: [0.39, 0.2, 0.45, 999] }, 610645: { holofoil: [2.79, 2, 3, 999] } };
  await services.blobs.put('prices/23821', JSON.stringify({ asOf: ASOF, rows }));
  await services.blobs.put('history/23821', JSON.stringify(addDay(null, rows, dayNumber(ASOF))));
  await services.blobs.put(`prices/${jpGroup()}`, JSON.stringify({ asOf: ASOF, rows: { 566544: { holofoil: [340, 300, 350, 900] } } }));
  // TCGdex by card id; undefined is a 404, 'down' an outage.
  tcgdex = { 'sv08.5-010': { id: 'sv08.5-010', name: 'Dipplin', localId: '010', hp: 80, types: ['Grass'], illustrator: 'Saboteri', image: 'https://assets.tcgdex.net/en/sv/sv08.5/010', set: { id: 'sv08.5' } } };
  vi.stubGlobal('fetch', async (url) => {
    const id = decodeURIComponent(String(url).split('/').pop());
    if (tcgdex === 'down') throw new Error('connection refused');
    return Object.hasOwn(tcgdex, id) ? Response.json(tcgdex[id]) : new Response('{}', { status: 404 });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const handle = router(routes);
async function call(path, body) {
  const request = new Request(`https://test${path}`, body ? { method: 'POST', body: JSON.stringify(body) } : {});
  const res = await handle(request, services);
  return { status: res.status, body: await res.json() };
}

describe('GET /api/cards/:id', () => {
  it('joins the catalogue, TCGdex and the stored prices', async () => {
    const { status, body } = await call('/api/cards/sv08.5-010');
    expect(status).toBe(200);
    expect(body.card).toMatchObject({
      id: 'sv08.5-010', lang: 'en', name: 'Dipplin', number: '010', hp: 80, illustrator: 'Saboteri',
      image: 'https://assets.tcgdex.net/en/sv/sv08.5/010/high.webp', set: { id: 'sv08.5', code: 'PRE', total: 131 }, prices: { currency: 'USD', eurUsd: 1.1 },
    });
    expect(body.card.prices.variants.map((v) => [v.label, v.price])).toEqual([['Normal', 0.19], ['Reverse Holo', 0.22], ['Poké Ball', 0.39], ['Master Ball', 2.79]]);
  });

  it('still answers for a catalogued card when TCGdex is down', async () => {
    tcgdex = 'down';
    const { status, body } = await call('/api/cards/sv08.5-010');
    expect(status).toBe(200);
    expect(body.card).toMatchObject({ name: 'Dipplin', hp: null, prices: { variants: [{ price: 0.19 }, {}, {}, {}] } });
  });

  it('uses TCGdex alone for a card newer than the catalogue', async () => {
    tcgdex['zz99-1'] = {
      id: 'zz99-1', name: 'Newmon', localId: '1', image: 'https://assets.tcgdex.net/en/zz/zz99/1', set: { id: 'zz99', name: 'New Set', cardCount: { official: 100 } },
      variants_detailed: [{ type: 'holo', size: 'standard', thirdParty: { tcgplayer: 5 }, pricing: { tcgplayer: { updated: ASOF, holofoil: { productId: 5, marketPrice: 9 } } } }],
    };
    const { body } = await call('/api/cards/zz99-1');
    expect(body.card).toMatchObject({ name: 'Newmon', set: { name: 'New Set', total: 100 }, prices: { variants: [{ key: 'tp-5-holofoil', price: 9, asOf: ASOF }] } });
  });

  it('knows Japanese cards, at the Japanese price only', async () => {
    const { body } = await call(`/api/cards/${JP}`);
    expect(body.card).toMatchObject({ id: JP, lang: 'ja', name: 'Charizard ex', number: '201', prices: { variants: [{ key: 'tp-566544-holofoil', price: 340 }] } });
    expect(body.card.prices.variants).toHaveLength(1);
  });

  it('answers 404 for a card that does not exist, and 502 when it cannot tell', async () => {
    expect((await call('/api/cards/nope-1')).status).toBe(404);
    expect((await call('/api/cards/jp-1')).status).toBe(404);
    expect((await call('/api/cards/..%2f..%2fsecret')).status).toBe(404);
    tcgdex = 'down';
    expect((await call('/api/cards/nope-2')).status).toBe(502);
  });

  it('leaves out TCG Pocket, which is not a physical card', async () => {
    tcgdex['A1-001'] = { id: 'A1-001', name: 'Bulbasaur', localId: '001', image: 'https://assets.tcgdex.net/en/tcgp/A1/001', set: { id: 'A1' } };
    expect((await call('/api/cards/A1-001')).status).toBe(404);
  });

  it('never calls a property name a card', async () => {
    for (const id of ['constructor', '__proto__', 'toString']) expect(await getCard(services, id)).toBeNull();
  });
});

it('asks nobody to wait for a visitor who left', async () => {
  const stuck = memoryServices({ assets: {} });
  stuck.asset = () => new Promise(() => {});
  getCard(stuck, 'sv08.5-010');
  expect((await getCard(services, 'sv08.5-010')).name).toBe('Dipplin');
});

describe('POST /api/cards/prices', () => {
  it('prices catalogued cards without asking TCGdex', async () => {
    tcgdex = 'down';
    const { body } = await call('/api/cards/prices', { ids: ['sv08.5-010', JP, 'sv08.5-010'] });
    expect(body.missing).toEqual([]);
    expect(Object.keys(body.prices)).toEqual(['sv08.5-010', JP]);
    expect(body.prices['sv08.5-010'].variants).toHaveLength(4);
  });

  it('reports cards it cannot price', async () => {
    const { body } = await call('/api/cards/prices', { ids: ['nope-1', 'jp-1', '../x', 7] });
    expect(body.prices).toEqual({});
    expect(body.missing.sort()).toEqual(['../x', 'jp-1', 'nope-1']);
  });

  it('asks TCGdex about only a few cards that may not exist', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch');
    const ids = Array.from({ length: 100 }, (_, i) => `nope-${i}`);
    expect((await call('/api/cards/prices', { ids })).body.missing).toHaveLength(100);
    expect(fetched).toHaveBeenCalledTimes(5);
    // Not even if one visitor asks one at a time: they'd use up everybody's.
    services.limit = vi.fn(async (name) => name !== 'visitor_lookup');
    expect((await call('/api/cards/other-0')).status).toBe(502);
    expect((await call('/api/cards/sv08.5-010')).status).toBe(200);
    expect(services.limit).not.toHaveBeenCalledWith('lookup', 'tcgdex');
    services.limit = async (name) => name !== 'lookup';
    expect((await call('/api/cards/other-1')).status).toBe(502);
    expect(fetched).toHaveBeenCalledTimes(5);
  });

  it('agrees with the card page about what TCGplayer prices', async () => {
    const pricing = { tcgplayer: { updated: ASOF, holofoil: { productId: 610365, marketPrice: 50 } } };
    tcgdex['sv08.5-010'] = { ...tcgdex['sv08.5-010'], pricing };
    await services.blobs.put('prices/23821', JSON.stringify({ asOf: ASOF, rows: {} }));
    expect((await getCard(services, 'sv08.5-010')).prices.variants).toEqual((await pricesFor(services, ['sv08.5-010'])).prices['sv08.5-010'].variants);
  });

  it('refuses more than 100 cards', async () => {
    expect((await call('/api/cards/prices', { ids: Array(101).fill('sv08.5-010') })).status).toBe(400);
    expect((await call('/api/cards/prices', { ids: 'sv08.5-010' })).status).toBe(400);
  });

  it('keeps TCGplayer prices out when tcgcsv is switched off', async () => {
    services.vars.TCGCSV_OFF = '1';
    const { prices } = await pricesFor(services, ['sv08.5-010', JP]);
    expect(Object.values(prices).flatMap((p) => p.variants).some((v) => v.source === 'tcgplayer')).toBe(false);
  });
});

describe('GET /api/cards/:id/history', () => {
  it('gives a variant’s daily prices, also by its old key', async () => {
    const want = { points: [['2026-12-06', 0.22]], source: 'tcgplayer' };
    expect((await call('/api/cards/sv08.5-010/history?variant=tp-610365-reverse-holofoil')).body).toEqual(want);
    expect((await call('/api/cards/sv08.5-010/history?variant=reverse-holofoil')).body).toEqual(want);
  });

  it('is empty for a variant without one', async () => {
    expect((await call('/api/cards/sv08.5-010/history?variant=tp-1-normal')).body).toEqual({ points: [], source: null });
    expect((await call('/api/cards/sv08.5-010/history')).body).toEqual({ points: [], source: null });
  });
});

describe('GET /api/search', () => {
  it('searches, pages, and picks the language', async () => {
    const { body } = await call('/api/search?q=charizard+199%2F165');
    expect(body.results[0]).toMatchObject({ id: 'sv03.5-199', lang: 'en' });
    const first = (await call('/api/search?q=pikachu')).body;
    const second = (await call('/api/search?q=pikachu&offset=30')).body;
    expect(first.results).toHaveLength(30);
    expect(second.results[0].id).not.toBe(first.results[0].id);
    expect((await call('/api/search?q=charizard&lang=ja')).body.results[0].lang).toBe('ja');
    expect((await call(`/api/search?q=${encodeURIComponent('リザードン')}`)).body.results[0]).toMatchObject({ lang: 'ja' });
  });

  it('copes with bad input', async () => {
    expect((await call('/api/search')).body).toEqual({ results: [], total: 0 });
    expect((await call('/api/search?q=a')).body.results).toEqual([]);
    expect((await call('/api/search?q=pikachu&offset=-5')).body.results).toHaveLength(30);
    expect((await call('/api/search?q=pikachu&offset=lots')).body.results).toHaveLength(30);
  });
});

describe('matching a reading', () => {
  const best = async (reading) => (await candidatesFor(services, reading))[0];

  it('finds the card when name, number and set agree', async () => {
    expect(await best({ name: 'Charizard ex', number: '199', setTotal: '165', lang: 'en' })).toMatchObject({ id: 'sv03.5-199', score: 11, agreed: ['name', 'number', 'setTotal'], codeAgrees: null });
    expect(await best({ name: 'Magikarp', number: '203', setCode: 'PAL' })).toMatchObject({ id: 'sv02-203', codeAgrees: true });
  });

  it('gets there with one field misread', async () => {
    expect((await best({ name: 'Charizrd ex', number: '199', setTotal: 165 })).id).toBe('sv03.5-199');
    expect((await best({ name: 'Umbreon VMAX', number: '', setTotal: 203 })).id).toMatch(/^swsh7-/);
    expect((await best({ name: '', number: '215', setTotal: 203 })).id).toBe('swsh7-215');
  });

  it('says when the set code points elsewhere, and ignores codes it does not know', async () => {
    const all = await candidatesFor(services, { name: 'Pikachu', number: '25', setCode: 'MEW' });
    expect(all[0]).toMatchObject({ id: 'sv03.5-025', codeAgrees: true });
    expect(all.slice(1).some((c) => c.codeAgrees === false)).toBe(true);
    expect((await best({ name: 'Pikachu', number: '25', setCode: 'QQQ' })).codeAgrees).toBeNull();
  });

  it('keeps languages apart', async () => {
    const all = await candidatesFor(services, { name: 'リザードンex', number: '201', setTotal: 165, lang: 'ja' });
    expect(all[0].id).toBe(JP);
    expect(all.every((c) => c.lang === 'ja')).toBe(true);
  });

  it('has nothing to say about nothing', async () => {
    expect(await candidatesFor(services, {})).toEqual([]);
  });
});

it('doesn’t wait for TCGdex when asked to be quick, unless it needs its prices', async () => {
  const fetched = vi.spyOn(globalThis, 'fetch');
  expect((await getCard(services, 'sv08.5-010', { quick: true })).prices.variants[0].price).toBe(0.19);
  expect(fetched).not.toHaveBeenCalled();
  await services.blobs.delete('prices/23821');
  forgetAll();
  await getCard(services, 'sv08.5-010', { quick: true });
  expect(fetched).toHaveBeenCalled();
});

it('getCards keeps the order and skips unknown cards', async () => {
  expect((await getCards(services, [JP, 'nope-1', 'sv08.5-010'])).map((c) => c.id)).toEqual([JP, 'sv08.5-010']);
});
