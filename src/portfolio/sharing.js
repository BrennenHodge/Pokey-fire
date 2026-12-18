// The owner's public link. A saved `share` is { id, key, at, total, cards }; the link behind it can
// be gone already (turned off on another device, or expired), and that is never an error.
import { api } from '../api';
import { snapshotItems } from '../portfolio';

const isGone = (err) => err.code === 'not-shared';

/** Publishes the collection, updating the saved link if there is one. Resolves to the `share` to save. */
export async function publish({ name, items, stats, poster, share }) {
  const body = { name, items: snapshotItems(items), poster };
  const saved = await api.savePortfolio({ ...body, share }).catch((err) => {
    if (share && isGone(err)) return api.savePortfolio(body);
    throw err;
  });
  return { id: saved.id, key: saved.key, at: saved.updatedAt, total: stats.total, cards: stats.cards };
}

/** Turns the link off. */
export async function unpublish(share) {
  await api.removePortfolio(share).catch((err) => {
    if (!isGone(err)) throw err;
  });
}
