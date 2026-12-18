// USD per million tokens, from the providers' price pages (December 2026).
const PRICES = {
  'grok-4.7': { input: 2, cached: 0.5, output: 6 },
  'grok-4.6': { input: 2, cached: 0.5, output: 6 },
  'grok-4.3': { input: 1.25, cached: 0.2, output: 2.5 },
  'claude-haiku-5-5': { input: 0.1, cached: 0.01, output: 0.5 },
  'claude-sonnet-5-5': { input: 2, cached: 0.1, output: 10 },
  'claude-opus-5-5': { input: 4, cached: 0.2, output: 20 },
};
// A model missing from the table counts as the dearest one, so the budget can't be overrun by a rename.
const UNKNOWN = { input: 4, cached: 4, output: 20 };

/** `input` includes `cached`; `output` includes any reasoning tokens. */
export function costOf(model, { input = 0, cached = 0, output = 0 }) {
  const p = PRICES[model] || UNKNOWN;
  return ((input - cached) * p.input + cached * p.cached + output * p.output) / 1e6;
}
