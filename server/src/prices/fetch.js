// Fetching from the public data feeds: a time limit and a plain name on every request.

const USER_AGENT = 'card-price-sync/1.0';
export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function fetchOk(url, { timeout = 8000, retries = 1 } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': USER_AGENT, accept: '*/*' }, signal: AbortSignal.timeout(timeout) });
      if (res.ok || res.status === 404) return res;
      throw new Error(`HTTP ${res.status} from ${url}`);
    } catch (err) {
      if (attempt >= retries) throw err;
      await wait(250 + Math.random() * 500);
    }
  }
}
