// The geometry of the value-over-time chart, kept free of drawing so it can be tested.

const DAY = 86_400_000;
const at = (date) => Date.parse(`${date}T12:00:00`);

export const RANGES = [
  { key: '30', label: '1 month', days: 30 },
  { key: '90', label: '3 months', days: 90 },
  { key: 'all', label: 'All', days: Infinity },
];

/** The points of the last `days` days. */
export function within(points, days) {
  if (!points.length || days === Infinity) return points;
  const from = at(points.at(-1).date) - days * DAY;
  return points.filter((p) => at(p.date) >= from);
}

/**
 * Places [{ date, total }] in a width x height box: { dots: [{ x, y, point }], line, area } where line and
 * area are SVG paths. Null with fewer than two points: one point isn't a trend.
 */
export function plot(points, { width, height, pad = 7 }) {
  if (points.length < 2 || width <= 0) return null;
  const times = points.map((p) => at(p.date));
  const values = points.map((p) => p.total);
  const [start, end] = [times[0], times.at(-1)];
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const x = (t) => 1 + ((t - start) / (end - start || 1)) * (width - 1 - pad); // room for the last dot
  const y = (v) => (high === low ? height / 2 : pad + (1 - (v - low) / (high - low)) * (height - pad * 2));
  const round = (n) => Math.round(n * 10) / 10;
  const dots = points.map((point, i) => ({ x: round(x(times[i])), y: round(y(point.total)), point }));
  const line = dots.map((d, i) => `${i ? 'L' : 'M'}${d.x} ${d.y}`).join('');
  return { dots, line, area: `${line}L${dots.at(-1).x} ${height}L${dots[0].x} ${height}Z` };
}

/** The dot nearest to a horizontal position. */
export const nearest = (dots, x) => dots.reduce((best, d) => (Math.abs(d.x - x) < Math.abs(best.x - x) ? d : best));
