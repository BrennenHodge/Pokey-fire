/**
 * A photo could not be read. `message` is for our logs only. `usd` is what trying cost; NaN when
 * nobody knows, as after a timeout, which leaves the budget at its estimate.
 */
export class ReaderError extends Error {
  constructor(message, { retryable = false, usd = 0 } = {}) {
    super(message);
    this.name = 'ReaderError';
    this.retryable = retryable;
    this.usd = usd;
  }
}
