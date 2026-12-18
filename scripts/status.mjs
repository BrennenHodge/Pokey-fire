// How the app is doing: scans, what they cost, and shared pages people have reported. It only reads.
// Needs `npx wrangler login`.
//
//   node scripts/status.mjs
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const where = process.argv.includes('--local') ? '--local' : '--remote';

function query(sql) {
  const args = ['d1', 'execute', 'DB', where, '--json', '--command', sql];
  const answer = execFileSync(process.execPath, [`${root}node_modules/wrangler/bin/wrangler.js`, ...args], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  return JSON.parse(answer)[0].results;
}

const days = query("SELECT value FROM blobs WHERE key >= 'status/' AND key < 'status0' ORDER BY key DESC LIMIT 14").map((row) => JSON.parse(row.value));
console.table(
  days.map(({ day, scans, usd, usdLimit, results, vaults, records, links }) => ({
    day,
    scans,
    sure: results.sure || 0,
    asked: results.check || 0,
    'not found': results.none || 0,
    failed: results.unread || 0,
    spent: `$${usd.toFixed(2)} of $${usdLimit}`,
    'new backups': vaults,
    'cards backed up': records,
    'new links': links,
  }))
);

const reports = query("SELECT key, value FROM blobs WHERE key >= 'report/' AND key < 'report0' ORDER BY key");
console.log(reports.length ? 'Reported pages:' : 'No reported pages.');
for (const { key, value } of reports) {
  const { reason, at } = JSON.parse(value);
  console.log(`  /p/${key.split('/')[1]}  ${at.slice(0, 10)}  ${reason}`);
}
