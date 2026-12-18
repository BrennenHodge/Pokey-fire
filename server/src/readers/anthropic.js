import Anthropic from '@anthropic-ai/sdk';
import { costOf } from './cost.js';
import { ReaderError } from './error.js';
import { PROMPT, READING_SCHEMA } from './reading.js';

export const name = 'anthropic';
export const defaultModel = (vars) => vars.CLAUDE_MODEL || 'claude-haiku-5-5';
export const configured = (vars) => Boolean(vars.ANTHROPIC_API_KEY);

export async function read({ image, mediaType, vars, model, effort = 'low', timeoutMs }) {
  const client = new Anthropic({ apiKey: vars.ANTHROPIC_API_KEY, maxRetries: 0, timeout: timeoutMs });
  let message;
  try {
    message = await client.messages.create({
      model,
      max_tokens: 1500,
      // Reading print needs no thinking. Only Haiku lets us switch it off.
      ...(model.startsWith('claude-haiku-5') && { thinking: { type: 'disabled' } }),
      output_config: { effort, format: { type: 'json_schema', schema: READING_SCHEMA } },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data: image } },
            { type: 'text', text: PROMPT },
          ],
        },
      ],
    });
  } catch (err) {
    if (err instanceof Anthropic.APIConnectionTimeoutError) throw new ReaderError('Claude timed out', { retryable: true, usd: NaN });
    if (err instanceof Anthropic.APIConnectionError) throw new ReaderError(`Claude unreachable: ${err.message}`, { retryable: true, usd: NaN });
    if (err instanceof Anthropic.APIError) throw new ReaderError(`Claude ${err.status}: ${err.message}`, { retryable: err.status >= 500 });
    throw err;
  }
  const u = message.usage;
  const cached = u.cache_read_input_tokens || 0;
  const usage = { input: u.input_tokens + cached, cached, output: u.output_tokens };
  const usd = costOf(model, usage);
  if (message.stop_reason === 'refusal') throw new ReaderError('Claude declined the photo', { usd });
  return { text: message.content.find((b) => b.type === 'text')?.text, usage, usd };
}
