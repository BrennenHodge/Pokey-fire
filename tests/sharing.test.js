import { beforeEach, expect, test, vi } from 'vitest';
import { api } from '../src/api';
import { publish, unpublish } from '../src/portfolio/sharing';

vi.mock('../src/api', () => ({ api: { savePortfolio: vi.fn(), removePortfolio: vi.fn() } }));

const gone = Object.assign(new Error('This portfolio link is no longer shared.'), { status: 404, code: 'not-shared' });
const share = { id: 'old', key: 'k', at: 'then', total: 1, cards: 1 };
const collection = { name: 'sam', items: [{ name: 'Pikachu', price: 2, quantity: 3 }], stats: { total: 6, cards: 3 }, poster: null };

beforeEach(() => {
  vi.resetAllMocks();
  api.savePortfolio.mockResolvedValue({ id: 'new', key: 'k2', updatedAt: 'now' });
});

test('publishing updates the saved link', async () => {
  expect(await publish({ ...collection, share })).toEqual({ id: 'new', key: 'k2', at: 'now', total: 6, cards: 3 });
  expect(api.savePortfolio).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'sam', share }));
});

test('a link that is gone is replaced by a new one', async () => {
  api.savePortfolio.mockRejectedValueOnce(gone);
  expect((await publish({ ...collection, share })).id).toBe('new');
  expect(api.savePortfolio.mock.lastCall[0].share).toBeUndefined();
});

test('any other problem is reported', async () => {
  api.savePortfolio.mockRejectedValueOnce(Object.assign(new Error('Only the owner can update this link.'), { code: 'not-owner' }));
  await expect(publish({ ...collection, share })).rejects.toThrow('Only the owner');
  api.removePortfolio.mockRejectedValueOnce(new Error('You’re offline.'));
  await expect(unpublish(share)).rejects.toThrow('offline');
});

test('turning off a link that is already gone works', async () => {
  api.removePortfolio.mockRejectedValueOnce(gone);
  await unpublish(share);
});
