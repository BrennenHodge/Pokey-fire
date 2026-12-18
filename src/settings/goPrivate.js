import { turnOffLink } from '../portfolio/shareLink';
import { setSetting } from '../store';

/**
 * Makes the collection private, which is only true once the shared link is really gone. Resolves to
 * whether there was a link. If anything fails, the setting stays off and this throws a message fit to show.
 */
export async function goPrivate() {
  const hadLink = await turnOffLink();
  if (!(await setSetting('priv', true))) throw new Error('That setting couldn’t be saved.');
  return hadLink;
}
