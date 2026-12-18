// A random id for this install, sent with each request (x-device) so scan limits are per device.
import Storage from 'expo-sqlite/kv-store';
import { randomId } from './random';

const KEY = 'pokey-fire-device';
let id = null;

export function deviceId() {
  if (id) return id;
  try {
    id = Storage.getItemSync(KEY);
    if (!id) Storage.setItemSync(KEY, (id = randomId()));
  } catch {
    id ||= randomId();
  }
  return id;
}
