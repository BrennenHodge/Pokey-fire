// Writes src/assetVersions.js: a short fingerprint of the scanner's files and of each card list, built into
// the app so it asks for /scan/worker.js?v=… and /data/catalogue-en.json?v=…. A new version is a new
// address, so after a deploy nobody gets yesterday's copy from a cache, and nothing mixes old and new.
// Runs before every web build (npm run build:web); tests/asset-versions.test.js checks it's current.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root));

// What the worker loads by itself. version.json carries each model file's own version.
export const SCAN_FILES = ['worker.js', 'pipeline.js', 'engine.js', 'ort.wasm.bundle.min.mjs', 'version.json'].map((f) => `public/scan/${f}`);

export function assetVersions() {
  const hash = createHash('sha256');
  // As text with \n line endings: a Windows checkout writes \r\n, and that mustn't change the version.
  for (const file of SCAN_FILES) hash.update(read(file).toString('utf8').replace(/\r\n/g, '\n'));
  const { en, ja } = JSON.parse(read('public/data/versions.json'));
  return { scan: hash.digest('hex').slice(0, 10), data: { en, ja } };
}

export const source = (versions) =>
  `// Made by scripts/asset-versions.mjs; don't edit. Fingerprints of the files the app downloads.\nexport default ${JSON.stringify(versions)};\n`;

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const text = source(assetVersions());
  writeFileSync(new URL('src/assetVersions.js', root), text);
  console.log(`src/assetVersions.js: ${text.split('\n')[1]}`);
}
