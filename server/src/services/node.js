// Services for the development server: databases in .data/ at the repo root (not inside server/,
// where the watcher would restart the server on every write), static files from public/.
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { localServices } from './local.js';

const repoFolder = (name) => fileURLToPath(new URL(`../../../${name}`, import.meta.url));

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.wasm': 'application/wasm',
};

async function fileResponse(folder, path) {
  const file = normalize(join(folder, decodeURIComponent(path === '/' ? '/index.html' : path)));
  if (!file.startsWith(normalize(folder) + sep)) return new Response(null, { status: 404 });
  try {
    return new Response(await readFile(file), { headers: { 'content-type': TYPES[extname(file)] || 'application/octet-stream' } });
  } catch {
    return new Response(null, { status: 404 });
  }
}

export function nodeServices({ dataDir = repoFolder('.data'), publicDir = repoFolder('public'), vars = process.env } = {}) {
  mkdirSync(dataDir, { recursive: true });
  const open = (name) => {
    const db = new DatabaseSync(join(dataDir, `${name}.sqlite`), { timeout: 5000 });
    db.exec('PRAGMA journal_mode = WAL'); // a price update in progress doesn't hold up reading
    return db;
  };
  return localServices({ open, vars, asset: (path) => fileResponse(publicDir, path) });
}
