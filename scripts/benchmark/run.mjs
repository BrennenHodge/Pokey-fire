// Measures how well, how fast and how cheaply card photos are identified.
//
//   node --env-file=server/.env scripts/benchmark/run.mjs <folder> [--config xai:grok-4.7:low]... [--yes | --dry]
//
// <folder> holds photos (.jpg, .png, .webp) and labels.csv (see label.mjs). A config is
// provider:model:effort; give several to compare them. Reading photos costs money, so without --yes
// this only prints an estimate. Readings are kept in <folder>/readings.json, and --dry matches those
// again for free, to test a change to the matching. The report goes to <folder>/report.md.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { matchReading } from '../../server/src/identify.js';
import { costOf } from '../../server/src/readers/cost.js';
import { readCard } from '../../server/src/readers/index.js';
import { memoryServices } from '../../server/src/services/memory.js';
import { parseLabels, report } from './score.mjs';

const MEDIA = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
// Roughly what a photo takes to read, for the estimate.
const TOKENS = { xai: { input: 2200, output: 350 }, anthropic: { input: 2500, output: 150 } };

const { values: options, positionals: [folder] } = parseArgs({
  allowPositionals: true,
  options: {
    config: { type: 'string', multiple: true, default: ['xai:grok-4.7:low'] },
    yes: { type: 'boolean', default: false },
    dry: { type: 'boolean', default: false },
  },
});
if (!folder) {
  console.error('Which folder of photos? See the top of this file.');
  process.exit(1);
}

const configs = options.config.map((text) => {
  const [provider, model, effort = 'low'] = text.split(':');
  if (!TOKENS[provider] || !model) throw new Error(`--config ${text}: expected something like xai:grok-4.7:low or anthropic:claude-haiku-5-5:low`);
  return { key: `${provider}:${model}:${effort}`, provider, model, effort };
});
const labels = parseLabels(readFileSync(join(folder, 'labels.csv'), 'utf8'));
const readingsFile = join(folder, 'readings.json');
const readings = existsSync(readingsFile) ? JSON.parse(readFileSync(readingsFile, 'utf8')) : {};

if (!options.dry) {
  const usd = configs.reduce((sum, c) => sum + labels.length * costOf(c.model, TOKENS[c.provider]), 0);
  console.log(`${labels.length} photos with ${configs.map((c) => c.key).join(', ')}: about $${usd.toFixed(2)}.`);
  if (!options.yes) {
    console.log('Run again with --yes to spend it.');
    process.exit(0);
  }
}

async function read(config, file) {
  if (options.dry) {
    const saved = readings[config.key]?.[file];
    if (!saved) throw new Error('no saved reading');
    return saved;
  }
  const image = readFileSync(join(folder, file)).toString('base64');
  const { reading, ms, usd } = await readCard({ image, mediaType: MEDIA[extname(file).toLowerCase()], vars: process.env, ...config });
  (readings[config.key] ||= {})[file] = { reading, ms, usd };
  writeFileSync(readingsFile, JSON.stringify(readings, null, 1));
  return { reading, ms, usd };
}

const services = memoryServices({ asset: async (path) => new Response(readFileSync(new URL(`../../public${path}`, import.meta.url))) });
const reports = [];
for (const config of configs) {
  const scans = [];
  for (const label of labels) {
    try {
      const { reading, ms, usd } = await read(config, label.file);
      const { status, reason, matches } = await matchReading(services, reading);
      scans.push({ label, status, reason, ids: matches.map((c) => c.id), variant: matches[0]?.suggestedVariant, reading, ms, usd });
    } catch (err) {
      scans.push({ label, error: err.message });
    }
  }
  reports.push(report(config.key, scans));
}
const text = reports.join('\n');
writeFileSync(join(folder, 'report.md'), text);
console.log(text);
