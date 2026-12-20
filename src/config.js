// What the server says is switched on (/api/config), asked once and shared.
import { api } from './api';

let asking = null;

/** Resolves to the server's settings. Rejects when it can't be reached; the next call asks again. */
export function getConfig() {
  asking ||= api.config().catch((err) => {
    asking = null;
    throw err;
  });
  return asking;
}
