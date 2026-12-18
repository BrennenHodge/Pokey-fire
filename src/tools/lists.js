// "Sort my cards": the groups cards are sorted into, and the lists made from them.
import { formatCsv } from '../store/csv';
import { plural } from '../portfolio';
import { priceLabel, stateLabel } from '../portfolio/worth';
import { money } from '../theme';

// In the order they're worth looking at.
export const GROUPS = [
  { key: 'sell', label: 'Sell', icon: 'cash-outline', hint: 'Worth listing one by one' },
  { key: 'grade', label: 'Grade', icon: 'ribbon-outline', hint: 'Worth grading if they’re flawless' },
  { key: 'keep', label: 'Keep', icon: 'heart-outline', hint: 'Better kept or traded than sold' },
  { key: 'bulk', label: 'Bulk', icon: 'cube-outline', hint: 'Sell together as one lot' },
  { key: 'check', label: 'Check', icon: 'eye-outline', hint: 'Need a closer look first' },
];

const where = (item) => [item.setName, item.number && `#${item.number}`].filter(Boolean).join(' ');

/** One card per line, ready to paste into a message or a listing. */
export function listText({ items, cards, value }) {
  const lines = items.map(({ item }) => {
    const details = [where(item), item.variantLabel, stateLabel(item)].filter(Boolean).join(', ');
    return `${item.quantity > 1 ? `${item.quantity} × ` : ''}${item.name}${details ? ` (${details})` : ''}: ${priceLabel(item)}${item.quantity > 1 && item.price != null ? ' each' : ''}`;
  });
  return `${lines.join('\n')}\n\n${plural(cards, 'card')}, ${money(value)} in total`;
}

export function listCsv({ items }) {
  const rows = items.map(({ item, reason }) => [item.name, item.setName, item.number, item.variantLabel, item.condition, item.grade ? `${item.grade.company} ${item.grade.value}` : '', item.quantity, item.price ?? '', reason]);
  return formatCsv([['name', 'set', 'number', 'variant', 'condition', 'grade', 'quantity', 'price', 'suggestion'], ...rows]);
}
