import { describe, expect, it } from 'vitest';
import { cardmarketUrl, ebaySoldUrl, tcgplayerUrl } from '../shared/links.js';

const card = { name: 'Charizard', number: '4', lang: 'en', set: { name: 'Base Set', total: 102 } };
const shadowless = { label: 'Shadowless Holo', shadowless: true, finish: 'holofoil', firstEdition: false, productId: 106999, url: 'https://www.tcgplayer.com/product/106999' };
const searchWords = (url) => new URL(url).searchParams.get('_nkw');

describe('marketplace links', () => {
  it('are plain without an affiliate', () => {
    expect(tcgplayerUrl(shadowless)).toBe('https://www.tcgplayer.com/product/106999');
    expect(tcgplayerUrl({ productId: 5 }, null)).toBe('https://www.tcgplayer.com/product/5');
    expect(tcgplayerUrl({ productId: null, url: null })).toBeNull();
    expect(tcgplayerUrl(null)).toBeNull();
  });

  it('go through the affiliate template when there is one', () => {
    expect(tcgplayerUrl(shadowless, 'https://partner.example/?u={url}')).toBe(`https://partner.example/?u=${encodeURIComponent(shadowless.url)}`);
    expect(tcgplayerUrl({ productId: null }, 'https://partner.example/?u={url}')).toBeNull();
    expect(tcgplayerUrl(shadowless, 'broken')).toBe(shadowless.url);
  });

  it('search eBay for sold copies of the printing and grade', () => {
    expect(searchWords(ebaySoldUrl(card))).toBe('Charizard 4/102 Base Set');
    expect(searchWords(ebaySoldUrl(card, shadowless, { company: 'PSA', value: '10' }))).toBe('Charizard 4/102 Base Set Shadowless Holo PSA 10');
    expect(new URL(ebaySoldUrl(card)).searchParams.get('LH_Sold')).toBe('1');
  });

  it('say when a card is Japanese, and work from a saved item', () => {
    expect(searchWords(ebaySoldUrl({ name: 'Eevee', number: '001', lang: 'ja', setName: 'Promos', setTotal: null }))).toBe('Eevee 001 Promos Japanese');
  });

  it('open Cardmarket’s page for the printing, or a search', () => {
    expect(cardmarketUrl(card, { cardmarket: { url: 'https://www.cardmarket.com/x' } })).toBe('https://www.cardmarket.com/x');
    expect(cardmarketUrl(card)).toContain('searchString=Charizard');
  });
});
