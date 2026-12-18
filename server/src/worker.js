// Cloudflare entry: serves /api/* and /p/*, leaves the rest to the static web build, runs the
// daily price update and hosts the Durable Objects. Bindings are in wrangler.jsonc.
import { DurableObject } from 'cloudflare:workers';
import { handle } from './app.js';
import { Budget, budgetLimits } from './budget.js';
import { runSync } from './prices/sync.js';
import { cloudflareServices } from './services/cloudflare.js';
import { Vault } from './vault.js';

const durableStorage = (storage) => ({
  sql: (query, ...params) => storage.sql.exec(query, ...params).toArray(),
  transaction: (work) => storage.transactionSync(work),
  clear: () => storage.deleteAll(),
});

export class VaultObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.vault = new Vault(durableStorage(ctx.storage));
  }
  create() { return this.vault.create(); }
  check(token) { return this.vault.check(token); }
  sync(args) { return this.vault.sync(args); }
  destroy(args) { return this.vault.destroy(args); }
  addPasskey(args) { return this.vault.addPasskey(args); }
  passkey(id) { return this.vault.passkey(id); }
  addToken(args) { return this.vault.addToken(args); }
}

export class BudgetObject extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.budget = new Budget(durableStorage(ctx.storage), budgetLimits(env));
  }
  reserve(who) { return this.budget.reserve(who); }
  settle(ticket, cost) { return this.budget.settle(ticket, cost); }
  take(...args) { return this.budget.take(...args); }
  note(result) { return this.budget.note(result); }
  status() { return this.budget.status(); }
}

export default {
  fetch: (request, env, ctx) => handle(request, cloudflareServices(env, ctx)),
  // One run does a slice of the work; the cron schedule repeats until the day's prices are in.
  async scheduled(_event, env, ctx) {
    const services = cloudflareServices(env, ctx);
    try {
      const status = await services.budget.status();
      await services.blobs.put(`status/${status.day}`, JSON.stringify(status)); // read by scripts/status.mjs
    } catch (err) {
      console.error('status not saved', err);
    }
    const result = await runSync(services, { maxRequests: 120, deadlineMs: 120_000 });
    console.log(JSON.stringify({ event: 'price-sync', ...result }));
  },
};
