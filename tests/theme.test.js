import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { money, palettes, relativeDate, shortDate } from '../src/theme.js';

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const SURFACES = ['bg', 'panel', 'raised', 'soft'];
const TEXT = ['text', 'muted', 'accentText', 'good', 'bad', 'warn'];
const ON_FILLS = [
  ['onAccent', 'accent'],
  ['onAccent', 'accentPressed'],
  ['onAccent', 'danger'],
  ['text', 'softPressed'],
  ['onInverse', 'inverse'],
  ['inverseAccent', 'inverse'],
  ['inverseBad', 'inverse'],
];

describe.each(Object.entries(palettes))('%s palette', (_name, c) => {
  const pairs = [...TEXT.flatMap((t) => SURFACES.map((s) => [t, s])), ...ON_FILLS];
  it.each(pairs)('%s is readable on %s', (text, surface) => {
    expect(contrast(c[text], c[surface])).toBeGreaterThanOrEqual(4.5);
  });
  it('outlines text fields visibly', () => {
    expect(contrast(c.field, c.panel)).toBeGreaterThanOrEqual(3);
  });
});

it('has the same tokens in light and dark', () => {
  expect(Object.keys(palettes.dark)).toEqual(Object.keys(palettes.light));
});

it('paints the same background before the app starts as after', () => {
  const read = (file) => readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8');
  for (const html of [read('index.html'), read('offline.html')]) {
    expect(html).toContain(palettes.light.bg);
    expect(html).toContain(palettes.dark.bg);
  }
  expect(JSON.parse(read('manifest.json'))).toMatchObject({ background_color: palettes.light.bg, theme_color: palettes.light.bg });
});

describe('formatting', () => {
  it('formats money, and shows a dash for no price', () => {
    expect(money(1234.5)).toBe('$1,234.50');
    expect(money(0)).toBe('$0.00');
    expect(money(3, 'EUR')).toBe('€3.00');
    expect(money(null)).toBe('—');
    expect(money(undefined)).toBe('—');
    expect(money(NaN)).toBe('—');
  });

  it('treats a plain date as that day here, whatever the time zone', () => {
    expect(shortDate('2026-12-06')).toContain('6');
    expect(shortDate('2026-12-06')).toContain('2026');
    expect(shortDate('not a date')).toBe(null);
    expect(shortDate(null)).toBe(null);
  });

  it('says how long ago something was', () => {
    const now = new Date(2026, 11, 6, 0, 30);
    expect(relativeDate('2026-12-06', now)).toBe('today');
    expect(relativeDate(new Date(2026, 11, 5, 23, 50).toISOString(), now)).toBe('yesterday');
    expect(relativeDate('2026-12-01', now)).toBe('5 days ago');
    expect(relativeDate('2026-10-01', now)).toBe(shortDate('2026-10-01'));
    expect(relativeDate('2026-12-09', now)).toBe(shortDate('2026-12-09'));
    expect(relativeDate('', now)).toBe(null);
  });
});
