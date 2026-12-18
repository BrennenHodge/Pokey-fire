// Runs the nightly price update by hand, into the development server's database (.data/).
//
//   node scripts/sync-prices.mjs
import { runSync } from '../server/src/prices/sync.js';
import { nodeServices } from '../server/src/services/node.js';

const started = Date.now();
const services = nodeServices();
const result = await runSync(services, { log: console.log });
console.log(`${result.done ? 'Done' : 'Not finished, run it again'}: ${result.processed} groups in ${Math.round((Date.now() - started) / 1000)} s, ${result.remaining} left, ${result.errors.length} errors`);
