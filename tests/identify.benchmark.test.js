import { describe, expect, it } from 'vitest';
import { formatLabels, parseLabels, percentile, report, summarize } from '../scripts/benchmark/score.mjs';

describe('labels.csv', () => {
  it('reads what it writes', () => {
    const labels = [
      { file: 'a.jpg', cardId: 'base1-4', variant: '', notes: 'glare, "bad" light' },
      { file: 'b, c.jpg', cardId: '-', variant: 'tp-1-normal', notes: '' },
    ];
    expect(parseLabels(formatLabels(labels))).toEqual(labels);
  });
  it('reads a spreadsheet’s version', () => {
    expect(parseLabels('\uFEFFfile,cardId,variant,notes\r\na.jpg,base1-4,,\r\nnot-done.jpg,,,\r\n')).toEqual([{ file: 'a.jpg', cardId: 'base1-4', variant: '', notes: '' }]);
  });
  it('refuses another file', () => expect(() => parseLabels('name,price\nx,1')).toThrow(/must start with/));
});

describe('scoring', () => {
  const scan = (cardId, status, ids, more) => ({ label: { file: `${cardId}.jpg`, cardId, variant: '' }, status, reason: null, ids, ms: 1000, usd: 0.004, ...more });
  const scans = [
    scan('a', 'sure', ['a']),
    scan('b', 'sure', ['x'], { ms: 9000 }),
    scan('c', 'check', ['x', 'c']),
    scan('d', 'check', ['d'], { label: { file: 'd.jpg', cardId: 'd', variant: 'holo' }, variant: 'holo' }),
    scan('-', 'none', [], { usd: NaN }),
    { label: { file: 'f.jpg', cardId: 'f' }, error: 'timed out' },
  ];

  it('adds up', () => {
    const { wrong, ...s } = summarize(scans);
    expect(s).toEqual({ scans: 6, failed: 1, right: 3, listed: 4, sure: 2, sureRight: 1, variants: 1, variantsRight: 1, p50: 1000, p95: 9000, usdPer1000: expect.closeTo(4) });
    expect(wrong.map((w) => w.label.file)).toEqual(['b.jpg', 'c.jpg', 'f.jpg']);
  });
  it('points out a wrong sure', () => {
    const text = report('xai:grok-4.7:low', scans);
    expect(text).toContain('**Wrong but sure** b.jpg: expected b, got sure x');
    expect(text).toContain('f.jpg: expected f, got failed: timed out');
    expect(text).toContain('Cost per 1,000 scans: $4.00');
  });
  it('copes with nothing', () => expect(report('x', [])).toContain('Exact card: none'));
  it('percentile', () => {
    expect(percentile([3, 1, 2], 0.5)).toBe(2);
    expect(percentile([], 0.5)).toBeNull();
  });
});
