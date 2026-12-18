import { useSyncExternalStore } from 'react';

const view = window.visualViewport;

function subscribe(fn) {
  view?.addEventListener('resize', fn);
  view?.addEventListener('scroll', fn);
  return () => {
    view?.removeEventListener('resize', fn);
    view?.removeEventListener('scroll', fn);
  };
}

// Less than this is a browser bar, not a keyboard.
const KEYBOARD = 120;
let last = null;

// iPhones lay the keyboard over the page, and push the page up behind it, without changing the page's
// size. (Zooming in also makes the part in view smaller.)
function read() {
  const hidden = view && view.scale < 1.05 ? document.documentElement.clientHeight - view.height : 0;
  if (hidden < KEYBOARD) last = null;
  else {
    const paddingTop = Math.max(0, Math.round(view.offsetTop));
    const paddingBottom = Math.max(0, Math.round(hidden - paddingTop));
    if (last?.paddingTop !== paddingTop || last?.paddingBottom !== paddingBottom) last = { paddingTop, paddingBottom };
  }
  return last;
}

/** The padding that keeps something clear of the keyboard, or null. */
export const useKeyboardSpace = () => useSyncExternalStore(subscribe, read, () => null);
