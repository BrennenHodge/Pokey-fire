import { useEffect, useState } from 'react';
import { useOnline } from './useOnline';

const AGAIN_MS = 4000;

/**
 * Which of several addresses of one picture to show, best first: { uri, onError }. When none of them load they all
 * get one more go a few seconds later, or once there's a connection again.
 */
export function usePicture(...uris) {
  const list = [...new Set(uris.filter(Boolean))];
  const key = list.join(' ');
  const online = useOnline();
  const [saved, setState] = useState({ key, failed: 0, again: false });
  const state = saved.key === key ? saved : { key, failed: 0, again: false };
  const waiting = online && !state.again && list.length > 0 && state.failed >= list.length;
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(() => setState({ key, failed: 0, again: true }), AGAIN_MS);
    return () => clearTimeout(timer);
  }, [waiting, key]);
  return { uri: list[state.failed], onError: () => setState({ ...state, failed: state.failed + 1 }) };
}
