// When the app comes to the front or leaves it. There's no reliable "back online" event without
// another package, so a retry timer covers that.
import { AppState } from 'react-native';

export const isOnline = () => true;

export function listen({ onShow, onHide }) {
  const subscription = AppState.addEventListener('change', (state) => (state === 'active' ? onShow() : onHide()));
  return () => subscription.remove();
}
