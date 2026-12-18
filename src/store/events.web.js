// When the app comes to the front or leaves it, and when the connection comes back.

export const isOnline = () => globalThis.navigator?.onLine !== false;

export function listen({ onShow, onHide, onOnline }) {
  if (typeof document === 'undefined') return () => {};
  const change = () => (document.visibilityState === 'visible' ? onShow() : onHide());
  // A page brought back by the back button missed everything other tabs announced.
  const back = (event) => event.persisted && onShow();
  document.addEventListener('visibilitychange', change);
  window.addEventListener('pageshow', back);
  window.addEventListener('focus', onShow);
  window.addEventListener('online', onOnline);
  return () => {
    document.removeEventListener('visibilitychange', change);
    window.removeEventListener('pageshow', back);
    window.removeEventListener('focus', onShow);
    window.removeEventListener('online', onOnline);
  };
}
