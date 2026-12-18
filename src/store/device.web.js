// A random id for this browser, sent with each request (x-device) so scan limits are per device.
import { randomId } from './random';

const KEY = 'pokey-fire-device';
let id = null;

export function deviceId() {
  if (id) return id;
  try {
    id = localStorage.getItem(KEY);
    if (!/^[a-z0-9]{16,40}$/.test(id || '')) localStorage.setItem(KEY, (id = randomId()));
  } catch {
    id ||= randomId();
  }
  return id;
}
