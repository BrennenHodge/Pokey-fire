// What saved cards add up to. `price` is per copy.

export const itemValue = (item) => (item.price || 0) * (item.quantity || 1);
export const cardCount = (items) => items.reduce((sum, i) => sum + (i.quantity || 1), 0);

/** Added up in whole cents, so a long list doesn't drift. */
export const totalValue = (items) => items.reduce((sum, i) => sum + Math.round(itemValue(i) * 100), 0) / 100;
