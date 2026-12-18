// The owner's public link, as it is saved. There can be more than one: restoring a backup brings its
// link, and the one this device had is still out there (see src/store/backup.js).
import { getSetting, setSetting, useSetting } from '../store';
import { unpublish } from './sharing';

/** [share, setShare]: the link in use, or failing that one left behind. */
export function useShare() {
  const [share, setShare] = useSetting('share');
  const [old] = useSetting('oldShares');
  return [share || old[0] || null, setShare];
}

/** Turns off every link there is. Resolves to whether there was one; throws a message fit to show. */
export async function turnOffLink() {
  const links = [getSetting('share'), ...(getSetting('oldShares') || [])].filter(Boolean);
  if (!links.length) return false;
  for (const link of links) {
    await unpublish(link).catch((err) => {
      throw new Error(`Your shared link is still on. ${err.message}`, { cause: err });
    });
  }
  if (!(await setSetting('share', null)) || !(await setSetting('oldShares', []))) throw new Error('That setting couldn’t be saved.');
  return true;
}
