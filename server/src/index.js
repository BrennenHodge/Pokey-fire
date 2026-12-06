// Local development server. In production the same routes run as a Cloudflare Worker (worker.js).
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { identifyProvider } from './identify.js';
import * as portfolios from './portfolios.js';
import * as routes from './routes.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '12mb' }));

const send = (res) => ([status, body]) => res.status(status).json(body);

app.get('/api/health', (_req, res) => send(res)(routes.health()));
app.post('/api/identify', async (req, res) => send(res)(await routes.identify(req.body)));
app.get('/api/search', async (req, res) => send(res)(await routes.search(req.query.q)));
app.get('/api/cards/:id', async (req, res) => send(res)(await routes.card(req.params.id)));

// Shared portfolios are kept as files in .data/ at the repo root during development (Workers KV
// in production). Not inside server/: the dev watcher restarts the server when files there change.
const dataDir = fileURLToPath(new URL('../../.data/', import.meta.url));
const fileOf = (key) => dataDir + key.replace(/[^a-z0-9]/g, '-');
const orNull = (promise) => promise.catch(() => null);
const store = {
  get: (key) => orNull(readFile(fileOf(key), 'utf8')),
  getBytes: (key) => orNull(readFile(fileOf(key))),
  put: async (key, value) => {
    await mkdir(dataDir, { recursive: true });
    await writeFile(fileOf(key), value);
  },
  putBytes: (key, bytes) => store.put(key, bytes),
  delete: (key) => rm(fileOf(key), { force: true }),
};

app.post('/api/portfolios', async (req, res) => send(res)(await portfolios.save(store, req.body)));
app.get('/api/portfolios/:id', async (req, res) => send(res)(await portfolios.get(store, req.params.id)));
app.delete('/api/portfolios/:id', async (req, res) => send(res)(await portfolios.remove(store, req.params.id, req.get('x-portfolio-key'))));
app.get('/api/portfolios/:id/poster.jpg', async (req, res) => {
  const bytes = await portfolios.poster(store, req.params.id);
  if (!bytes) return res.status(404).end();
  res.type('image/jpeg').send(Buffer.from(bytes));
});

const port = Number(process.env.PORT) || 8797;
app.listen(port, () => {
  console.log(`Pokey Fire API on http://localhost:${port} (recognition: ${identifyProvider() || 'off, set XAI_API_KEY'})`);
});
