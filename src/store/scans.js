// Photos waiting to be identified. Pictures are kept apart from the rest, so nothing else that is
// saved ever rewrites one.
import { StoreError } from './engine';
import { randomId } from './random';

export const toQueue = (scans, images) =>
  [...scans.entries()]
    .map(([id, { rev, synced, ...scan }]) => ({ id, ...scan, image: images.get(id)?.image ?? null }))
    .sort((a, b) => a.addedAt - b.addedAt);

export function createScanQueue({ engine, now, list }) {
  return {
    list,
    async add({ image, lang = 'en' }) {
      const id = randomId(16);
      const scan = { lang, status: 'waiting', addedAt: now() };
      await engine.mutate([['scans', id], ['images', id]], (tx) => {
        tx.put('scans', id, scan);
        tx.put('images', id, { image });
      });
      return id;
    },
    update: (id, { id: _id, image: _image, ...patch }) =>
      engine.mutate([['scans', id]], (tx) => {
        const scan = tx.get('scans', id);
        if (!scan) throw new StoreError('That photo isn’t in the queue any more.', 'gone');
        tx.put('scans', id, { ...scan, ...patch });
      }),
    remove: (id) =>
      engine.mutate([['scans', id], ['images', id]], (tx) => {
        tx.remove('scans', id);
        tx.remove('images', id);
      }),
  };
}
