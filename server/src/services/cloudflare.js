// Services in production, from the bindings in wrangler.jsonc.
import { blobStore } from './blobs.js';

const kvOptions = ({ ttl } = {}) => (ttl ? { expirationTtl: Math.max(60, ttl) } : undefined);

export function cloudflareServices(env, ctx) {
  const kv = env.PORTFOLIOS;
  const db = async (sql, ...params) => (await env.DB.prepare(sql).bind(...params).all()).results;
  const budget = () => env.BUDGET.get(env.BUDGET.idFromName('budget'));
  return {
    kv: {
      get: (key) => kv.get(key),
      getBytes: (key) => kv.get(key, 'arrayBuffer'),
      put: (key, value, options) => kv.put(key, value, kvOptions(options)),
      putBytes: (key, bytes, options) => kv.put(key, bytes, kvOptions(options)),
      delete: (key) => kv.delete(key),
    },
    db,
    blobs: blobStore(db),
    vault: (id) => env.VAULT.get(env.VAULT.idFromName(id)),
    budget: {
      // If the counter can't be reached, nobody scans: better than spending without a limit.
      async reserve(who) {
        try {
          return await budget().reserve(who);
        } catch (err) {
          console.error('budget unavailable', err);
          return { ok: false, code: 'daily-limit', retryAfter: 60 };
        }
      },
      async settle(ticket, cost) {
        try {
          await budget().settle(ticket, cost);
        } catch (err) {
          // The reservation stays counted at its estimate.
          console.error('budget not settled', err);
        }
      },
      async take(...args) {
        try {
          return await budget().take(...args);
        } catch (err) {
          console.error('budget unavailable', err);
          return false;
        }
      },
      async note(result) {
        try {
          await budget().note(result);
        } catch (err) {
          console.error('result not counted', err);
        }
      },
      status: () => budget().status(),
    },
    mail: ({ to, subject, text, html }) => env.EMAIL.send({ from: { email: 'signin@pokefire.app', name: 'Poke Fire' }, to, subject, text, html }),
    asset: (path) => env.ASSETS.fetch(new URL(path, 'https://assets.local')),
    vars: Object.fromEntries(Object.entries(env).filter(([, value]) => typeof value === 'string')),
    async limit(name, key) {
      const limiter = env[`${name.toUpperCase()}_LIMITER`];
      if (!limiter) {
        console.error(`no rate limiter called ${name}`);
        return false;
      }
      return (await limiter.limit({ key })).success;
    },
    waitUntil: (promise) => ctx.waitUntil(promise),
  };
}
