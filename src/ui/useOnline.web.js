import { useSyncExternalStore } from 'react';

function subscribe(fn) {
  window.addEventListener('online', fn);
  window.addEventListener('offline', fn);
  return () => {
    window.removeEventListener('online', fn);
    window.removeEventListener('offline', fn);
  };
}

/** False when the browser knows there's no connection. */
export const useOnline = () => useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
