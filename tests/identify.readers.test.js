import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { costOf } from '../server/src/readers/cost.js';
import { identifyProvider, readCard, ReaderError } from '../server/src/readers/index.js';
import { cleanReading, READING_SCHEMA } from '../server/src/readers/reading.js';

const ANSWER = {
  is_pokemon_card: true, name: 'Charizard ex', number: '199', set_total: '165', set_code: 'MEW', set_name: '151',
  language: 'en', first_edition: false, shadowless: false, finish: 'holofoil', legible: true,
};
const READING = {
  isCard: true, name: 'Charizard ex', number: '199', setTotal: 165, setCode: 'MEW', setName: '151',
  lang: 'en', firstEdition: false, shadowless: false, finish: 'holofoil', graded: false, stamped: false, legible: true,
};
const photo = { image: '/9j/AAAA', mediaType: 'image/jpeg' };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const grok = (text, usage = { input_tokens: 1000, output_tokens: 100, total_tokens: 1300, output_tokens_details: { reasoning_tokens: 200 } }) =>
  json({ output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text }] }], usage });
const claude = (text, more) =>
  json({ type: 'message', role: 'assistant', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 2000, output_tokens: 100 }, ...more });

let fetchMock;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('which reader', () => {
  it.each([
    [{}, null],
    [{ XAI_API_KEY: 'x' }, 'xai'],
    [{ ANTHROPIC_API_KEY: 'a' }, 'anthropic'],
    [{ XAI_API_KEY: 'x', ANTHROPIC_API_KEY: 'a' }, 'xai'],
    [{ XAI_API_KEY: 'x', ANTHROPIC_API_KEY: 'a', IDENTIFY_PROVIDER: 'anthropic' }, 'anthropic'],
    [{ XAI_API_KEY: 'x', IDENTIFY_PROVIDER: 'anthropic' }, null],
  ])('%j -> %s', (vars, expected) => expect(identifyProvider(vars)).toBe(expected));
});

describe('xAI', () => {
  const vars = { XAI_API_KEY: 'secret-key' };

  it('reads a card at low effort, with the answer capped and not stored', async () => {
    fetchMock.mockResolvedValueOnce(grok(JSON.stringify(ANSWER)));
    const result = await readCard({ ...photo, vars });
    expect(result).toMatchObject({ reading: READING, provider: 'xai', model: 'grok-4.7', attempts: 1 });
    const [url, { headers, body }] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.x.ai/v1/responses');
    expect(headers.authorization).toBe('Bearer secret-key');
    expect(JSON.parse(body)).toMatchObject({ model: 'grok-4.7', reasoning: { effort: 'low' }, store: false, max_output_tokens: expect.any(Number) });
    // 1,000 in at $2 a million; 300 out, reasoning included, at $6.
    expect(result.usd).toBeCloseTo(0.0038, 6);
  });
  it('uses the charge xAI reports', async () => {
    fetchMock.mockResolvedValueOnce(grok(JSON.stringify(ANSWER), { input_tokens: 1, output_tokens: 1, cost_in_usd_ticks: 42_000_000 }));
    expect((await readCard({ ...photo, vars })).usd).toBeCloseTo(0.0042, 8);
  });
  it('takes the model from XAI_MODEL', async () => {
    fetchMock.mockResolvedValueOnce(grok(JSON.stringify(ANSWER)));
    expect((await readCard({ ...photo, vars: { ...vars, XAI_MODEL: 'grok-4.3' } })).model).toBe('grok-4.3');
  });
  it('tries once more after a server error', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'busy' }, 503)).mockResolvedValueOnce(grok(JSON.stringify(ANSWER)));
    expect(await readCard({ ...photo, vars })).toMatchObject({ reading: READING, attempts: 2 });
  });
  it('survives an error page that is not JSON', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>502</html>', { status: 502 })).mockResolvedValueOnce(grok(JSON.stringify(ANSWER)));
    expect(await readCard({ ...photo, vars })).toMatchObject({ attempts: 2 });
  });
  it('gives up after the second failure', async () => {
    fetchMock.mockImplementation(async () => json({ error: 'busy' }, 500));
    await expect(readCard({ ...photo, vars })).rejects.toThrow(ReaderError);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it.each([[400, NaN], [401, 0], [403, 0.05], [429, 0]])('does not repeat a %i, which costs $%d', async (status, usd) => {
    fetchMock.mockImplementation(async () => json({ error: 'no' }, status));
    expect(await readCard({ ...photo, vars }).catch((e) => e)).toMatchObject({ name: 'ReaderError', usd });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('counts what xAI charges for a photo that breaks its rules', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'Content violates usage guidelines.' }, 400));
    expect((await readCard({ ...photo, vars }).catch((e) => e)).usd).toBe(0.05);
  });
  it.each([
    ['no connection', () => Promise.reject(new TypeError('fetch failed'))],
    ['an error page', async () => new Response('<html>', { status: 502 })],
    ['no usage in the answer', async () => grok('not JSON', null)],
  ])('doesn’t call it free when it can’t tell: %s', async (_, reply) => {
    fetchMock.mockImplementation(reply);
    expect((await readCard({ ...photo, vars }).catch((e) => e)).usd).toBeNaN();
  });
  it.each([['not JSON', 'Sorry, I can’t'], ['half an answer', '{"name": "Char'], ['a bare value', '"Charizard"'], ['nothing', undefined]])(
    'fails on %s, but still counts the cost', async (_, text) => {
      fetchMock.mockResolvedValueOnce(grok(text));
      const err = await readCard({ ...photo, vars }).catch((e) => e);
      expect(err).toBeInstanceOf(ReaderError);
      expect(err.usd).toBeCloseTo(0.0038, 6);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );
  it('tries again after a timeout while there is time, and leaves the cost unknown', async () => {
    const timeout = Object.assign(new Error('timed out'), { name: 'TimeoutError' });
    fetchMock.mockRejectedValueOnce(timeout).mockResolvedValueOnce(grok(JSON.stringify(ANSWER)));
    expect(await readCard({ ...photo, vars })).toMatchObject({ attempts: 2, usd: NaN });
  });
  it('does not try again when there is no time left', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    fetchMock.mockImplementation(async () => {
      vi.setSystemTime(Date.now() + 22_000);
      return json({ error: 'busy' }, 500);
    });
    await expect(readCard({ ...photo, vars })).rejects.toThrow(ReaderError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('Claude', () => {
  const vars = { ANTHROPIC_API_KEY: 'secret-key' };

  it('reads a card with Haiku, without thinking', async () => {
    fetchMock.mockResolvedValueOnce(claude(JSON.stringify(ANSWER)));
    const result = await readCard({ ...photo, vars });
    expect(result).toMatchObject({ reading: READING, provider: 'anthropic', model: 'claude-haiku-5-5' });
    expect(result.usd).toBeCloseTo(0.00025, 8);
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(sent).toMatchObject({ model: 'claude-haiku-5-5', thinking: { type: 'disabled' }, output_config: { effort: 'low', format: { type: 'json_schema' } } });
  });
  it('leaves thinking alone on models that don’t let it be switched off', async () => {
    fetchMock.mockResolvedValueOnce(claude(JSON.stringify(ANSWER)));
    await readCard({ ...photo, vars: { ...vars, CLAUDE_MODEL: 'claude-opus-5-5' } });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).not.toHaveProperty('thinking');
  });
  it('tries once more when overloaded, but not when refused', async () => {
    fetchMock.mockResolvedValueOnce(json({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }, 529)).mockResolvedValueOnce(claude(JSON.stringify(ANSWER)));
    expect(await readCard({ ...photo, vars })).toMatchObject({ attempts: 2 });
    fetchMock.mockReset().mockResolvedValueOnce(claude('', { stop_reason: 'refusal' }));
    await expect(readCard({ ...photo, vars })).rejects.toThrow(ReaderError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('cleanReading', () => {
  const clean = (answer) => cleanReading({ ...ANSWER, ...answer });

  it.each([
    [{ number: '199/165', set_total: '' }, { number: '199', setTotal: 165 }],
    [{ number: ' #025 ' }, { number: '025' }],
    [{ number: 'No. 25' }, { number: '25' }],
    [{ number: 'tg05', set_total: 'TG30' }, { number: 'TG05', setTotal: 30 }],
    [{ set_total: '1O2' }, { setTotal: 102 }],
    [{ set_total: '/165' }, { setTotal: 165 }],
    [{ set_total: 'lots' }, { setTotal: null }],
    [{ set_total: '' }, { setTotal: null }],
    [{ number: 'SVP EN 020', set_code: '', set_total: '' }, { number: '020', setCode: 'SVP' }],
    [{ number: '020', set_code: 'SVP EN' }, { number: '020', setCode: 'SVP' }],
    [{ number: 'SWSH020', set_code: '' }, { number: 'SWSH020', setCode: '' }],
    [{ number: '098/SV-P', set_code: '', set_total: '' }, { number: '098', setCode: 'SV-P', setTotal: null }],
    [{ language: 'ja' }, { lang: 'ja' }],
    [{ language: 'Klingon' }, { lang: 'en' }],
    [{ finish: 'shiny' }, { finish: 'unknown' }],
  ])('%j -> %j', (answer, expected) => expect(clean(answer)).toMatchObject(expected));

  it('copes with anything', () => {
    for (const raw of [null, undefined, 5, 'x', [], {}, { name: 7, number: {}, set_total: 165, set_code: null }]) {
      expect(cleanReading(raw)).toMatchObject({ isCard: false, name: '', number: '', setTotal: null, setCode: '', lang: 'en' });
    }
  });
  it('asks for every field', () => {
    expect(READING_SCHEMA.required).toEqual(Object.keys(READING_SCHEMA.properties));
    expect(READING_SCHEMA.properties).not.toHaveProperty('notes');
  });
});

it('counts a model it has no price for as a dear one', () => {
  expect(costOf('grok-9', { input: 1000, output: 100 })).toBeGreaterThan(costOf('grok-4.7', { input: 1000, output: 100 }));
});
