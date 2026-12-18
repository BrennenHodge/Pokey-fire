// Back button, back gesture and Escape in the browser.
import { arrival } from './account/arrival';
import { syncHistory } from './navState';

/** Where to start, as { tab, pages }. App shortcuts open /?tab=collection; a reload stays where it was. */
export function startPlace() {
  if (arrival()) return { tab: 'collection', pages: [{ name: 'account', params: {} }] };
  const params = new URLSearchParams(window.location.search);
  const tab = params.get('tab');
  if (!tab) return window.history.state ?? {};
  params.delete('tab');
  const rest = params.toString();
  window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : ''));
  return { tab };
}

export function connectBack(nav) {
  const { sync, popped } = syncHistory(nav, window.history);

  // Wait for the end of the tick, so "close this and open that" is one step rather than two.
  let queued = false;
  const unsubscribe = nav.subscribe(() => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      sync();
    });
  });
  const onPop = (e) => popped(e.state);
  const onKey = (e) => {
    if (e.key !== 'Escape' || e.isComposing || !nav.getState().entries.length) return;
    e.preventDefault();
    nav.back();
  };
  window.addEventListener('popstate', onPop);
  // On the way down: text fields keep key presses to themselves.
  window.addEventListener('keydown', onKey, true);
  return () => {
    unsubscribe();
    window.removeEventListener('popstate', onPop);
    window.removeEventListener('keydown', onKey, true);
  };
}
