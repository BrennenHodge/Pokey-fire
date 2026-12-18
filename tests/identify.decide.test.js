import { describe, expect, it } from 'vitest';
import { cleanReading } from '../server/src/readers/reading.js';
import { decide, suggestedPrinting, withReprints } from '../server/src/identify.js';
import rows from './identify.cards.json';

// About 1,600 real catalogue cards, every one of which is a candidate in every case below.
const CARDS = rows.map(([id, lang, name, number, setId, setName, setTotal]) => ({ id, lang, name, number, setId, setName, setTotal }));
const CODES = { 'sv03.5': 'MEW', sv02: 'PAL', 'sv08.5': 'PRE', 'sv04.5': 'PAF', sv01: 'SVI', svp: 'SVP', sv2a: 'SV2A', sv4a: 'SV4A', 'sv-p': 'SV-P', me06: 'DLR', mep: 'MEP' };

function scan(answer, options) {
  const reading = cleanReading({ is_pokemon_card: true, language: 'en', legible: true, finish: 'unknown', ...answer });
  const known = Object.values(CODES).includes(reading.setCode);
  const candidates = CARDS.map((c) => (known ? { ...c, codeAgrees: CODES[c.setId] === reading.setCode } : c));
  const { status, reason, ranked } = decide(reading, withReprints(reading, candidates), options);
  return { status, reason, ids: ranked.map((c) => c.id) };
}

// "Charizard 4/102" -> a reading
function card(print, extra) {
  const [, name, number = '', set_total = ''] = print.match(/^(.*?)(?: ([^\s/]*\d[^\s/]*)(?:\/(\S+))?)?$/);
  return { name, number, set_total, ...extra };
}

describe('sure: name, number and set agree on one card', () => {
  it.each([
    ['Scyther 10/64', 'base2-10'],
    ['Lugia 9/111', 'neo1-9'],
    ['Charizard 4/130', 'base4-4', 'Base Set 2, not Base Set'],
    ['Charizard 3/110', 'lc-3', 'Legendary Collection'],
    ['Charizard 11/108', 'xy12-11', 'Evolutions'],
    ['Charizard GX 150/147', 'sm3-150'],
    ['Charizard-GX 150/147', 'sm3-150', 'hyphen'],
    ['Charizard-EX 11/106', 'xy2-11', 'Flashfire, not Generations'],
    ['Charizard EX 11/83', 'g1-11', 'Generations, not Flashfire'],
    ['M Charizard-EX 13/106', 'xy2-13', 'used to find Muk'],
    ['Mega Charizard EX 13/106', 'xy2-13', 'M written out'],
    ['Umbreon VMAX 215/203', 'swsh7-215'],
    ['Charizard ex 199/165', 'sv03.5-199'],
    ['Charizard EX 199/165', 'sv03.5-199', 'wrong capitals'],
    ['Pikachu 025/165', 'sv03.5-025'],
    ['Pikachu 25/165', 'sv03.5-025', 'no leading zero'],
    ['Pikachu 025/l65', 'sv03.5-025', 'l for 1 in the total'],
    ['Iono 269/193', 'sv02-269'],
    ["Blaine's Charizard 2/132", 'gym2-2'],
    ['Blaine’s Charizard 2/132', 'gym2-2', 'curly apostrophe'],
    ['Dark Charizard 4/82', 'base5-4'],
    ["Farfetch'd 45/68", 'sm115-45', 'catalogue has a curly apostrophe'],
    ['Poke Ball 185/198', 'sv01-185', 'no accent'],
    ['Poké Ball 64/64', 'base2-64'],
    ['Charizard δ 4/100', 'ex14-4'],
    ['Charizard Delta Species 4/100', 'ex14-4'],
    ['Rayquaza ☆ 107/107', 'ex8-107'],
    ['Rayquaza Star 107/107', 'ex8-107'],
    ['Victini Prism Star 7/70', 'sm7.5-7'],
    ['Arceus LV.X 94/99', 'pl4-94'],
    ['Arceus Lv.X 94/99', 'pl4-94'],
    ["Iono's Bellibolt ex 172/159", 'sv09-172'],
    ["Professor's Research 23/25", 'cel25-23', 'catalogue adds the professor in brackets'],
    ['Umbreon V TG22/TG30', 'swsh9tg-TG22'],
    ['Giratina VSTAR GG69/GG70', 'swsh12.5gg-GG69'],
    ['Charizard VMAX SV107/SV122', 'swsh4.5sv-SV107', 'Shining Fates vault'],
    ['Charizard-GX SV49/SV94', 'sma-SV49', 'Hidden Fates vault'],
    ['Gardevoir RC10/RC25', 'bw11-RC10', 'filed under the main set’s total'],
    ['Pikachu SWSH020', 'swshp-SWSH020', 'promo, no total'],
    ['Umbreon GX SM36', 'smp-SM36', 'promo'],
    ['Umbreon BW93', 'bwp-BW93', 'promo'],
    ['Umbreon H29/H32', 'ecard2-H29', 'holo subset numbering'],
    ['Pikachu 173/165', 'sv03.5-173'],
  ])('%s -> %s (%s)', (print, id) => {
    const result = scan(card(print));
    expect(result).toMatchObject({ status: 'sure', reason: null });
    expect(result.ids[0]).toBe(id);
  });

  it('uses the printed set code to settle same number, same total', () => {
    expect(scan(card('Exeggcute 001/131', { set_code: 'PRE' }))).toMatchObject({ status: 'sure', ids: ['sv08.5-001'] });
  });
  it('reads "199/165" left in the number field', () => {
    expect(scan({ name: 'Charizard ex', number: '199/165', set_total: '' })).toMatchObject({ status: 'sure', ids: ['sv03.5-199'] });
  });
  it.each(['SVP EN 053', 'SVP053'])('promo printed with its code: %s', (number) => {
    expect(scan({ name: 'Mew ex', number })).toMatchObject({ status: 'sure', ids: ['svp-053'] });
  });
  it('Japanese 151 Charizard ex is the Japanese card', () => {
    const result = scan(card('Charizard ex 201/165', { language: 'ja', set_code: 'sv2a' }));
    expect(result).toMatchObject({ status: 'sure', ids: ['jp-566544'] });
  });
  it('Japanese promo', () => {
    expect(scan({ name: "Fukuoka's Pikachu", number: '289/SV-P', language: 'ja' })).toMatchObject({ status: 'sure', ids: ['jp-658431'] });
  });
});

describe('check: cards whose print is the same', () => {
  it.each([
    ['Charizard 4/102', ['base1-4', 'cel25cc-CC002', '30th-c-001'], 'both Classic Collections'],
    ['Pikachu 58/102', ['base1-58', '30th-c-014']],
    ['Blastoise 2/102', ['base1-2', 'cel25cc-CC001']],
    ['Umbreon ★ 17/17', ['pop5-17', 'cel25cc-CC015']],
    ['Mew ex 88/92', ['ex12-88', 'cel25cc-CC013']],
    ['Gardevoir ex δ 93/101', ['ex15-93', 'cel25cc-CC014']],
    ['M Rayquaza-EX 76/108', ['xy6-76', 'cel25cc-CC024']],
    ['Magikarp 203/193', ['sv02-203', '30th-c-030']],
    ['Lugia 149/147', ['ecard2-149', '30th-c-029']],
    ['Gengar 94/102', ['hgss4-94', '30th-c-018'], 'Gengar Prime'],
    ['Pikachu 5/12', ['2014xy-5', '2017sm-5'], 'McDonald’s 2014 and 2017'],
    ['Blaziken 1/106', ['dp4-1', 'ex9-1']],
    ['Exeggcute 1/131', ['sm6-1', 'sv08.5-001']],
    ['Gardevoir TG05/TG30', ['swsh10tg-TG05', 'swsh12tg-TG05']],
    ['Charizard G 20/147', ['pl3-20', 'sm3-20'], 'one letter from Charizard GX'],
    ['Pikachu 25', ['sv03.5-025', '30th-025', '2021swsh-25'], 'no total'],
  ])('%s -> %s (%s)', (print, ids) => {
    const result = scan(card(print));
    expect(result).toMatchObject({ status: 'check', reason: 'several' });
    expect(result.ids.slice(0, ids.length).sort()).toEqual([...ids].sort());
  });

  it('puts the set the reader guessed first', () => {
    expect(scan(card('Charizard 4/102', { set_name: 'Celebrations Classic Collection' })).ids[0]).toBe('cel25cc-CC002');
    expect(scan(card('Charizard 4/102', { set_name: 'Base Set' })).ids[0]).toBe('base1-4');
  });
  it('Japanese pattern foils print the same number', () => {
    expect(scan(card('Pikachu 025/165', { language: 'ja', set_code: 'sv2a' }))).toMatchObject({ status: 'check', reason: 'several', ids: ['jp-566370', 'jp-566573', 'jp-566726'] });
  });
});

describe('check: something was misread', () => {
  it.each([
    ['Charizrd ex 199/165', 'sv03.5-199', 'name slip'],
    ['Charizard 199/165', 'sv03.5-199', 'lost the ex'],
    ['Charizard 2/132', 'gym2-2', 'lost the owner'],
    ['Charizard 4/100', 'ex14-4', 'lost the δ'],
    ['Arceus 94/99', 'pl4-94', 'lost the LV.X'],
    ['Umbreon VMAX 2I5/203', 'swsh7-215', 'I for 1'],
    ['Umbreon VMAX 2l5/203', 'swsh7-215', 'l for 1'],
    ['Pikachu O25/165', 'sv03.5-025', 'O for 0'],
    ['Pokemon Iono 269/193', 'sv02-269', 'a word too many'],
    ['Umbreon V 22/30', 'swsh9tg-TG22', 'lost the TG'],
    ['Charizard ex 199/185', 'sv03.5-199', 'wrong total'],
    ['Iono 268/193', 'sv02-269', 'wrong digit'],
  ])('%s -> maybe %s (%s)', (print, id) => {
    const result = scan(card(print));
    expect(result).toMatchObject({ status: 'check', reason: 'partial' });
    expect(result.ids).toContain(id);
  });

  it('a photo the reader found hard to read is never sure', () => {
    expect(scan(card('Umbreon VMAX 215/203', { legible: false }))).toMatchObject({ status: 'check', reason: 'partial' });
    expect(scan(card('Umbreon VMAX 215/203', { graded: true }))).toMatchObject({ status: 'check', reason: 'partial' });
    expect(scan(card('Umbreon VMAX 215/203', { stamped: true }))).toMatchObject({ status: 'check', reason: 'partial' });
  });
  it('a promo that lost its prefix is not taken for another card', () => {
    const result = scan(card('Pikachu 020'));
    expect(result.status).toBe('check');
    expect(result.ids).toContain('swshp-SWSH020');
  });
  it('a set code that contradicts the total is never sure', () => {
    expect(scan(card('Charizard ex 199/165', { set_code: 'PAL' })).status).toBe('check');
  });
  it('a Japanese name left in kana is found by its set and number', () => {
    expect(scan({ name: 'リザードンex', number: '201', set_total: '165', set_code: 'sv2a', language: 'ja' })).toMatchObject({ status: 'check', ids: ['jp-566544'] });
  });
});

describe('no number', () => {
  it('offers the cards of the set that was read', () => {
    const result = scan(card('Charizard ex', { set_total: '165', set_code: 'MEW' }));
    expect(result).toMatchObject({ status: 'check', reason: 'number' });
    expect(result.ids.sort()).toEqual(['sv03.5-006', 'sv03.5-183', 'sv03.5-199']);
  });
  it('is never sure, even of a name only one card has', () => {
    expect(scan(card("Fukuoka's Pikachu", { language: 'ja' }))).toMatchObject({ status: 'check', reason: 'number', ids: ['jp-658431'] });
  });
  it('does not guess between dozens of cards', () => {
    expect(scan(card('Pikachu'))).toEqual({ status: 'none', reason: 'number', ids: [] });
  });
  it('falls back to what the phone recognised', () => {
    expect(scan(card('Pikachu'), { preferred: ['base1-58'] })).toEqual({ status: 'check', reason: 'number', ids: ['base1-58'] });
    expect(scan({ name: '', number: '' }, { preferred: ['base1-58'] })).toEqual({ status: 'check', reason: 'unreadable', ids: ['base1-58'] });
  });
});

describe('none', () => {
  it.each([
    ['not a card', { is_pokemon_card: false, name: '', number: '' }, 'not-a-card'],
    ['not a card, whatever it says', { is_pokemon_card: false, name: 'Charizard', number: '4', set_total: '102' }, 'not-a-card'],
    ['nothing readable', { name: '', number: '' }, 'unreadable'],
    ['no such card', { name: 'Black Lotus', number: '232', set_total: '302' }, 'no-match'],
    ['a real name with a number it never had', { name: 'Iono', number: '4', set_total: '102' }, 'no-match'],
    ['Spanish Charizard is not priced as English', card('Charizard ex 199/165', { language: 'es' }), 'language'],
    ['Korean', card('Pikachu 025/165', { language: 'ko' }), 'language'],
    ['a language we don’t know', card('Pikachu 025/165', { language: 'other' }), 'language'],
    ['Japanese is never matched to English', card('Umbreon VMAX 215/203', { language: 'ja' }), 'no-match'],
  ])('%s', (_, answer, reason) => {
    expect(scan(answer)).toEqual({ status: 'none', reason, ids: [] });
  });
});

describe('on-device suggestions', () => {
  it('come first among look-alikes but don’t settle them', () => {
    const result = scan(card('Charizard 4/102'), { preferred: ['cel25cc-CC002'] });
    expect(result).toMatchObject({ status: 'check', reason: 'several' });
    expect(result.ids[0]).toBe('cel25cc-CC002');
  });
  it('lose to a clear reading', () => {
    const result = scan(card('Charizard ex 199/165'), { preferred: ['sv03.5-006'] });
    expect(result.status).toBe('sure');
    expect(result.ids[0]).toBe('sv03.5-199');
  });
});

describe('one card in ten, read perfectly', () => {
  const english = CARDS.filter((c, i) => i % 10 === 0 && c.lang === 'en' && !/^(cel25cc|30th-c)$/.test(c.setId));
  const results = english.map((c) => [c, scan({ name: c.name, number: c.number, set_total: /promo/i.test(c.setName) ? '' : String(c.setTotal ?? '') })]);

  it('is never mistaken for another card', () => {
    expect(results.filter(([c, r]) => r.status === 'sure' && r.ids[0] !== c.id)).toEqual([]);
  });
  it('is always among the matches', () => {
    expect(results.filter(([c, r]) => !r.ids.includes(c.id)).map(([c]) => c.id)).toEqual([]);
  });
  it('is nearly always sure', () => {
    expect(results.filter(([, r]) => r.status === 'sure').length / results.length).toBeGreaterThan(0.9);
  });
});

describe('suggestedPrinting', () => {
  const v = (key, finish, price, more) => ({ key, finish, price, firstEdition: false, shadowless: false, stamped: false, source: 'tcgplayer', ...more });
  const base = [v('unlimited', 'holofoil', 961), v('first', 'holofoil', 3344, { firstEdition: true, shadowless: true })];

  it('needs a stamp to suggest a 1st Edition', () => {
    expect(suggestedPrinting(base, { finish: 'holofoil', firstEdition: false, shadowless: false })).toBe('unlimited');
    expect(suggestedPrinting(base, { finish: 'holofoil', firstEdition: true, shadowless: true })).toBe('first');
  });
  it('lets foil decide only when it hardly moves the price', () => {
    const cheap = [v('normal', 'normal', 0.2), v('reverse', 'reverse-holofoil', 0.3)];
    const dear = [v('normal', 'normal', 2), v('reverse', 'reverse-holofoil', 30)];
    const shiny = { finish: 'reverse-holofoil', firstEdition: false, shadowless: false };
    expect(suggestedPrinting(cheap, shiny)).toBe('reverse');
    expect(suggestedPrinting(dear, shiny)).toBe('normal');
  });
  it('has nothing to suggest without printings', () => {
    expect(suggestedPrinting([], { finish: 'unknown' })).toBeNull();
  });
});
