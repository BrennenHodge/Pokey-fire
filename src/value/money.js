// Shared number helpers for src/value. A price we can't use is always null, never 0 or NaN.
export const cents = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/** A usable price (zero included) or null. */
export const price = (n) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null);

export const copies = (item) => (Number.isFinite(item?.quantity) ? Math.max(0, Math.floor(item.quantity)) : 1);

/** "$1,234.50", for sentences. Screens format their own numbers with theme.money. */
export const usd = (n) => `$${Math.abs(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;

/** "$1,235": whole dollars, for numbers that are estimates anyway. */
export const dollars = (n) => usd(Math.round(n)).slice(0, -3);
