// The stores reject listings that are too long or use other companies' names to get found.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (file) => readFileSync(new URL(`../store/${file}`, import.meta.url), 'utf8').trim();

describe('store listing', () => {
  it.each([
    ['app-store/name.txt', 30],
    ['app-store/subtitle.txt', 30],
    ['app-store/keywords.txt', 100],
    ['app-store/promotional-text.txt', 170],
    ['app-store/description.txt', 4000],
    ['app-store/review-notes.txt', 4000],
    ['app-store/whats-new.txt', 4000],
    ['google-play/title.txt', 30],
    ['google-play/short-description.txt', 80],
    ['google-play/full-description.txt', 4000],
    ['google-play/whats-new.txt', 500],
  ])('%s fits in %i', (file, max) => {
    expect(read(file)).toBeTruthy();
    expect(Buffer.byteLength(read(file))).toBeLessThanOrEqual(max);
  });

  it('keeps other brands out of names and keywords', () => {
    for (const file of ['app-store/name.txt', 'app-store/subtitle.txt', 'app-store/keywords.txt', 'google-play/title.txt', 'google-play/short-description.txt']) {
      expect(read(file)).not.toMatch(/pok[eé]mon|nintendo|tcgplayer|ebay|psa\b|pikachu|charizard/i);
    }
  });

  it('says it is unofficial in both descriptions', () => {
    for (const file of ['app-store/description.txt', 'google-play/full-description.txt']) expect(read(file)).toMatch(/not affiliated with/);
  });
});
