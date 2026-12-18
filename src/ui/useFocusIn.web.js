import { useEffect, useState } from 'react';

/** Moves keyboard focus into `ref` when it opens, and back to where it was when it closes. */
export function useFocusIn(ref) {
  const [before] = useState(() => document.activeElement);
  useEffect(() => {
    if (ref.current && !ref.current.contains(document.activeElement)) ref.current.focus({ preventScroll: true });
    return () => {
      // After React has made the page behind reachable again.
      setTimeout(() => {
        const lost = !document.activeElement || document.activeElement === document.body;
        if (lost && before?.isConnected) before.focus({ preventScroll: true });
      });
    };
  }, [ref, before]);
}
