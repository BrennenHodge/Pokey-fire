import { expect, test } from 'vitest';
import { layOut, nearest, pointsIn, priceTicks, rangesFor } from '../src/card/chart.js';

const points = [['2026-01-01', 10], ['2026-11-01', 12], ['2026-12-01', 20], ['2026-12-06', 18]];

test('offers only the ranges that show something more', () => {
  const keys = (p) => rangesFor(p).map((r) => r.key);
  expect(keys(points)).toEqual(['1M', '3M', '1Y']);
  expect(keys(points.slice(1))).toEqual(['1M', '3M']);
  expect(keys(points.slice(2))).toEqual(['1M']);
  expect(keys(points.slice(3))).toEqual([]);
});

test('holds a price until the day it changed, and carries one in from before the range', () => {
  expect(pointsIn(points, 30)).toEqual([['2026-11-06', 12], ['2026-11-30', 12], ['2026-12-01', 20], ['2026-12-05', 20], ['2026-12-06', 18]]);
  expect(pointsIn([['2026-12-05', 1], ['2026-12-06', 2]], 30)).toEqual([['2026-12-05', 1], ['2026-12-06', 2]]);
  expect(pointsIn([], 30)).toEqual([]);
});

test('lines sit on round prices that cover every point', () => {
  expect(priceTicks(237, 340)).toEqual([200, 300, 400]);
  for (const [low, high] of [[0.01, 0.02], [5, 5], [0, 0], [0.15, 0.28], [961.06, 12345.67], [99.99, 100.01], [100000, 100000]]) {
    const ticks = priceTicks(low, high);
    expect(ticks.length).toBeGreaterThanOrEqual(2);
    expect(ticks.length).toBeLessThanOrEqual(4);
    expect(ticks[0]).toBeLessThanOrEqual(low);
    expect(ticks.at(-1)).toBeGreaterThanOrEqual(high);
    expect(new Set(ticks).size).toBe(ticks.length);
  }
});

test('places the points inside the plot, and finds the one under a finger', () => {
  const { dots } = layOut(pointsIn(points, 365), { width: 300, height: 160 });
  for (const d of dots) {
    expect(d.x).toBeGreaterThanOrEqual(6);
    expect(d.x).toBeLessThanOrEqual(294);
    expect(d.y).toBeGreaterThanOrEqual(6);
    expect(d.y).toBeLessThanOrEqual(154);
  }
  expect(nearest(dots, -50)).toBe(0);
  expect(nearest(dots, 9999)).toBe(dots.length - 1);
  expect(dots[nearest(dots, dots[2].x + 1)].date).toBe(dots[2].date);
});
