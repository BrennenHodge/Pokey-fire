// Euro to US dollar rate (European Central Bank, through Frankfurter), for Cardmarket's prices. The last
// good rate is stored, so a failed lookup never takes prices down.
import { fetchOk } from './fetch.js';

const KEY = 'fx/eur-usd';
const FRESH_MS = 24 * 3600 * 1000;
const HOLD_MS = 10 * 60 * 1000;
let memory = { rate: null, at: 0, until: 0 };

async function refresh(services) {
  try {
    const res = await fetchOk('https://api.frankfurter.dev/v1/latest?base=EUR&symbols=USD', { timeout: 4000, retries: 0 });
    const rate = (await res.json())?.rates?.USD;
    if (!(rate > 0)) throw new Error('no rate in the answer');
    memory = { rate, at: Date.now(), until: Date.now() + FRESH_MS };
    await services.blobs.put(KEY, JSON.stringify({ rate, at: memory.at }));
  } catch (err) {
    console.error('exchange rate lookup failed', err.message);
    memory = { ...memory, until: Date.now() + HOLD_MS };
  }
  return memory.rate;
}

/** Dollars per euro, or null if it has never been known. Only the very first call waits for the network. */
export async function eurUsd(services) {
  if (Date.now() < memory.until) return memory.rate;
  if (!memory.rate) {
    const stored = JSON.parse((await services.blobs.get(KEY)) || 'null');
    if (stored) memory = { ...stored, until: 0 };
  }
  if (!memory.rate) return refresh(services);
  if (Date.now() - memory.at >= FRESH_MS) {
    memory.until = Date.now() + HOLD_MS;
    services.waitUntil(refresh(services));
  }
  return memory.rate;
}

export const refreshRate = refresh;

export function forgetRate() {
  memory = { rate: null, at: 0, until: 0 };
}
