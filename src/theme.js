// Design tokens and number/date formatting. tests/theme.test.js checks every text colour
// against every surface (at least 4.5:1), so change a colour here and run the tests.
import { createContext, useContext } from 'react';

/** Brand orange. Decorative only (marks, charts): it is too light for text or button fills. */
export const ORANGE = '#ff5a1f';

export const palettes = {
  light: {
    bg: '#f5f6f8',
    panel: '#ffffff',
    raised: '#ffffff', // sheets and dialogs
    soft: '#e2e6ec', // selected states, placeholders, secondary buttons
    softPressed: '#d5dae2',
    text: '#14161a',
    muted: '#565c67',
    line: '#dfe3e9',
    field: '#838a96', // text field outline (3:1 against the panel)
    accent: '#cc450e',
    accentPressed: '#a93608',
    accentText: '#b53a08',
    onAccent: '#ffffff',
    good: '#0b6b3a',
    bad: '#b3261e',
    warn: '#7a4f00',
    danger: '#b3261e', // destructive button fill
    inverse: '#1c1f24', // toasts
    onInverse: '#f3f4f6',
    inverseAccent: '#ff9a73',
    inverseBad: '#ff9c94',
    scrim: 'rgba(12,14,18,0.5)',
    lift: '0px 8px 32px rgba(16,20,28,0.18)',
  },
  dark: {
    bg: '#0c0d10',
    panel: '#16181c',
    raised: '#1e2126',
    soft: '#2c3039',
    softPressed: '#383d48',
    text: '#f3f4f6',
    muted: '#a3a9b5',
    line: '#282c34',
    field: '#6b7280',
    accent: '#cc450e',
    accentPressed: '#a93608',
    accentText: '#ff8f63',
    onAccent: '#ffffff',
    good: '#4ade80',
    bad: '#ff8a80',
    warn: '#f5b94a',
    danger: '#c4352c',
    inverse: '#f3f4f6',
    onInverse: '#14161a',
    inverseAccent: '#b53a08',
    inverseBad: '#b3261e',
    scrim: 'rgba(0,0,0,0.65)',
    lift: '0px 8px 32px rgba(0,0,0,0.6)',
  },
};

// Spacing is always a multiple of 4: space.sm is the gap inside a group, space.lg the page gutter.
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const radius = { sm: 8, md: 12, lg: 16, xl: 20, pill: 999 };

/** Window width (px) from which the tab bar becomes a side rail and sheets become dialogs. */
export const WIDE = 900;
export const TAB_BAR_HEIGHT = 60;

// Type scale. Spread into a style and add a colour: { ...type.heading, color: c.text }.
export const type = {
  display: { fontSize: 40, lineHeight: 46, fontWeight: '700', letterSpacing: -1 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.6 },
  heading: { fontSize: 18, lineHeight: 24, fontWeight: '700', letterSpacing: -0.2 },
  body: { fontSize: 16, lineHeight: 24 },
  label: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  small: { fontSize: 14, lineHeight: 20 },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '600' },
};

/** Digits that all take the same width, so prices line up in columns. */
export const tabular = { fontVariant: ['tabular-nums'] };

export const ThemeContext = createContext({ c: palettes.light, dark: false });
export const useTheme = () => useContext(ThemeContext);

const formatters = {};
export function money(value, currency = 'USD') {
  if (value == null || Number.isNaN(value)) return '—';
  formatters[currency] ||= new Intl.NumberFormat('en-US', { style: 'currency', currency });
  return formatters[currency].format(value);
}

/** "$12.30", "About $12.30" for an estimate, "No price" when there is none. */
export function worthText(value, estimate) {
  if (value == null || Number.isNaN(value)) return 'No price';
  return estimate ? `About ${money(value)}` : money(value);
}

// A plain date ("2026-12-06") means that day here, not midnight UTC (which is the day before in the US).
function toDate(value) {
  if (value == null || value === '') return null;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function shortDate(value) {
  return toDate(value)?.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) ?? null;
}

/** "today", "yesterday", "5 days ago", then the date. */
export function relativeDate(value, now = new Date()) {
  const d = toDate(value);
  if (!d) return null;
  const midnight = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(d)) / 86400000);
  if (days <= 0) return days === 0 ? 'today' : shortDate(value);
  if (days === 1) return 'yesterday';
  return days < 14 ? `${days} days ago` : shortDate(value);
}
