// Local development server. In production the same handler runs as a Cloudflare Worker (worker.js).
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { handle } from './app.js';
import { identifyProvider } from './readers/index.js';
import { nodeServices } from './services/node.js';

const services = nodeServices();

function toRequest(req) {
  const headers = new Headers(Object.entries(req.headers).map(([name, value]) => [name, String(value)]));
  // Set by Cloudflare in production, so whatever the caller claims is replaced here too.
  headers.set('cf-connecting-ip', req.socket.remoteAddress);
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Readable.toWeb(req);
  return new Request(new URL(req.url, `http://${req.headers.host || 'localhost'}`), { method: req.method, headers, body, duplex: 'half' });
}

const server = createServer(async (req, res) => {
  try {
    const response = await handle(toRequest(req), services);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) await pipeline(Readable.fromWeb(response.body), res);
    else res.end();
  } catch (err) {
    // The caller went away, or sent something that isn't a request.
    console.error('request dropped:', err.message);
    if (!res.headersSent) res.writeHead(400);
    res.end();
  }
});

const port = Number(process.env.PORT) || 8797;
server.listen(port, () => {
  console.log(`Poke Fire API on http://localhost:${port} (recognition: ${identifyProvider(process.env) || 'off, set XAI_API_KEY'})`);
});
