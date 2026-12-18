// The Android Back button. (The web version ties navigation to browser history.)
import { BackHandler } from 'react-native';

export const startPlace = () => ({});

export function connectBack(nav) {
  const sub = BackHandler.addEventListener('hardwareBackPress', nav.back);
  return () => sub.remove();
}
