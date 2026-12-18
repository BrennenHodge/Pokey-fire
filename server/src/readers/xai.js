import { costOf } from './cost.js';
import { ReaderError } from './error.js';
import { PROMPT, READING_SCHEMA } from './reading.js';

export const name = 'xai';
export const defaultModel = (vars) => vars.XAI_MODEL || 'grok-4.7';
export const configured = (vars) => Boolean(vars.XAI_API_KEY);

// What a refused request costs. A photo that breaks xAI's rules is charged at a flat rate; being told to go
// away is free. Anything else we can't tell, so the estimate stands.
const VIOLATION_USD = 0.05;
function refusalCost(status, body) {
  if (status === 403 || /violat|usage guideline/i.test(JSON.stringify(body))) return VIOLATION_USD;
  return status === 401 || status === 429 ? 0 : NaN;
}

export async function read({ image, mediaType, vars, model, effort = 'low', timeoutMs }) {
  let res;
  let body;
  try {
    res = await fetch('https://api.x.ai/v1/responses', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${vars.XAI_API_KEY}` },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        model,
        store: false,
        // Grok 4.7 always reasons; low is the least it will do.
        reasoning: { effort },
        max_output_tokens: 400,
        input: [
          {
            role: 'user',
            content: [
              { type: 'input_image', image_url: `data:${mediaType};base64,${image}`, detail: 'high' },
              { type: 'input_text', text: PROMPT },
            ],
          },
        ],
        text: { format: { type: 'json_schema', name: 'card', schema: READING_SCHEMA, strict: true } },
      }),
    });
    body = await res.json();
  } catch (err) {
    if (err.name === 'TimeoutError') throw new ReaderError('xAI timed out', { retryable: true, usd: NaN });
    // No usable reply: a dropped connection, or an error page instead of JSON.
    throw new ReaderError(`xAI ${res ? res.status : 'unreachable'}: ${err.message}`, { retryable: !res || res.status >= 500, usd: NaN });
  }
  if (!res.ok) throw new ReaderError(`xAI ${res.status}: ${JSON.stringify(body).slice(0, 300)}`, { retryable: res.status >= 500, usd: refusalCost(res.status, body) });

  const u = body.usage || {};
  const input = u.input_tokens || 0;
  // xAI counts reasoning outside output_tokens in some replies; total_tokens always has everything.
  const output = u.total_tokens ? u.total_tokens - input : u.output_tokens || 0;
  const usage = { input, cached: u.input_tokens_details?.cached_tokens || 0, output };
  // xAI reports the exact charge in "ticks", ten billion to the dollar.
  const usd = u.cost_in_usd_ticks ? u.cost_in_usd_ticks / 1e10 : body.usage ? costOf(model, usage) : NaN;
  const text = (body.output || [])
    .filter((item) => item.type === 'message')
    .flatMap((item) => item.content || [])
    .find((part) => part.type === 'output_text')?.text;
  return { text, usage, usd };
}
