// Reads a card's printed details from a photo with whichever AI provider is set up.
import * as anthropic from './anthropic.js';
import { ReaderError } from './error.js';
import { cleanReading } from './reading.js';
import * as xai from './xai.js';

export { ReaderError } from './error.js';

const READERS = { xai, anthropic };

// The app gives up on a scan after 30 s, so leave a few seconds for matching.
const ATTEMPT_MS = 20_000;
const TOTAL_MS = 26_000;
const MIN_RETRY_MS = 5_000;

/** 'xai', 'anthropic', or null when scanning is off. IDENTIFY_PROVIDER picks one; otherwise xAI wins when both have keys. */
export function identifyProvider(vars) {
  const chosen = vars.IDENTIFY_PROVIDER;
  const names = chosen ? [chosen] : Object.keys(READERS);
  return names.find((n) => READERS[n]?.configured(vars)) ?? null;
}

function parse({ text, usd }) {
  try {
    const raw = JSON.parse(text);
    if (raw && typeof raw === 'object') return raw;
  } catch {}
  throw new ReaderError(`unusable answer: ${String(text).slice(0, 200)}`, { usd });
}

/**
 * -> { reading, usd, usage, ms, provider, model, attempts }. Throws ReaderError. Either way `usd`
 * covers every attempt made, and is NaN when one of them timed out.
 */
export async function readCard({ image, mediaType, lang, vars, provider = identifyProvider(vars), model, effort }) {
  const reader = READERS[provider];
  model ||= reader.defaultModel(vars);
  const started = Date.now();
  let usd = 0;
  for (let attempts = 1; ; attempts++) {
    const left = TOTAL_MS - (Date.now() - started);
    try {
      const answer = await reader.read({ image, mediaType, vars, model, effort, timeoutMs: Math.min(ATTEMPT_MS, left) });
      const reading = cleanReading(parse(answer), lang);
      usd += answer.usd;
      const ms = Date.now() - started;
      console.log(JSON.stringify({ event: 'card-read', provider, model, ms, attempts, usd, ...answer.usage }));
      return { reading, usd, usage: answer.usage, ms, provider, model, attempts };
    } catch (err) {
      usd += err.usd ?? 0;
      const ms = Date.now() - started;
      console.error(JSON.stringify({ event: 'card-read-failed', provider, model, ms, attempts, usd, error: err.message }));
      if (err.retryable && attempts === 1 && TOTAL_MS - ms >= MIN_RETRY_MS) continue;
      throw new ReaderError(err.message, { usd });
    }
  }
}
