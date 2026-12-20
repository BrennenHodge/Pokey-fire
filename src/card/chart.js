// The numbers behind the price chart. A point is [date 'YYYY-MM-DD', price].

const DAY = 86400000;
const time = (date) => Date.parse(`${date}T00:00:00Z`);
const dateOf = (t) => new Date(t).toISOString().slice(0, 10);

export const RANGES = [
  { key: '1M', label: '1M', days: 30, words: 'past month' },
  { key: '3M', label: '3M', days: 91, words: 'past 3 months' },
  { key: '1Y', label: '1Y', days: 365, words: 'past year' },
];

/** The ranges worth offering: a longer one only when there are prices that the shorter one leaves out. */
export function rangesFor(points) {
  if (points.length < 2) return [];
  const span = (time(points.at(-1)[0]) - time(points[0][0])) / DAY;
  return RANGES.filter((r, i) => i === 0 || span > RANGES[i - 1].days);
}

/**
 * The points in a range. Only days when the price changed are stored, so a price is carried forward
 * to the day before the next one: a straight line between the two would show prices that never were.
 */
export function pointsIn(points, days) {
  if (!points.length) return [];
  const start = time(points.at(-1)[0]) - days * DAY;
  const out = [];
  points.forEach(([date, price], i) => {
    const from = Math.max(time(date), start);
    const next = points[i + 1] && time(points[i + 1][0]);
    if (next != null && next <= start) return;
    out.push([dateOf(from), price]);
    if (next != null && next - DAY > from) out.push([dateOf(next - DAY), price]);
  });
  return out;
}

/** The points from the last `days` days, as they were stored. */
export function recent(points, days) {
  if (!points.length) return [];
  const start = time(points.at(-1)[0]) - days * DAY;
  return points.filter(([date]) => time(date) >= start);
}

const STEPS = [1, 2, 2.5, 5, 10];

/** Two to four round prices covering the points. */
export function priceTicks(low, high) {
  const spread = high - low || Math.max(high * 0.1, 0.1);
  const rough = spread / 2;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(0.01, size * STEPS.find((s) => s * size >= rough - 1e-9));
  const first = Math.max(0, Math.floor(low / step + 1e-9));
  const last = Math.max(first + 1, Math.ceil(high / step - 1e-9));
  return Array.from({ length: last - first + 1 }, (_, i) => Math.round((first + i) * step * 100) / 100);
}

/** Where everything goes in a plot of this size: [{ x, y, date, price }] and the horizontal lines. */
export function layOut(points, { width, height, inset = 6 }) {
  const prices = points.map((p) => p[1]);
  const ticks = priceTicks(Math.min(...prices), Math.max(...prices));
  const [floor, top] = [ticks[0], ticks.at(-1)];
  const [from, to] = [time(points[0][0]), time(points.at(-1)[0])];
  const x = (date) => inset + ((time(date) - from) / (to - from || 1)) * (width - inset * 2);
  const y = (price) => inset + (1 - (price - floor) / (top - floor)) * (height - inset * 2);
  return {
    dots: points.map(([date, price]) => ({ date, price, x: x(date), y: y(price) })),
    lines: ticks.map((price) => ({ price, y: y(price) })),
  };
}

/** The dot nearest to `x`, by index. */
export const nearest = (dots, x) => dots.reduce((best, d, i) => (Math.abs(d.x - x) < Math.abs(dots[best].x - x) ? i : best), 0);
