import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { handle } from '../server/src/app.js';
import { contentSecurityPolicy, inlineScriptHashes } from '../server/src/security.js';
import { memoryServices } from '../server/src/services/memory.js';

const PAGE = '<html><head><title>Poke Fire</title><script>var a = 1;</script><script src="/_expo/app.js"></script></head><body></body></html>';
const ask = (path, init) => new Request(`https://example.test${path}`, init);

let logs;
beforeEach(() => {
  logs = vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('content security policy', () => {
  test('allows exactly the page’s inline scripts', () => {
    const hash = createHash('sha256').update('var a = 1;').digest('base64');
    expect(inlineScriptHashes(PAGE)).toEqual([`'sha256-${hash}'`]);
    expect(inlineScriptHashes('<script type="application/json" id="x">{"a":1}</script>')).toEqual([]);
    expect(contentSecurityPolicy(PAGE)).toContain(`script-src 'self' 'wasm-unsafe-eval' https://js.stripe.com 'sha256-${hash}'`);
  });

  test('covers both inline scripts of the real page', () => {
    const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
    expect(inlineScriptHashes(html)).toHaveLength(2);
  });

  test('the pages the Worker sends carry the security headers', async () => {
    const services = memoryServices({ assets: { '/': PAGE } });
    for (const path of ['/signin', '/p/abcdefghij']) {
      const response = await handle(ask(path, { headers: { accept: 'text/html' } }), services);
      expect(response.headers.get('strict-transport-security')).toBe('max-age=31536000');
      expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
      expect(response.headers.get('content-security-policy-report-only')).toContain("'sha256-");
      expect(await response.text()).toContain('<title>');
    }
  });

  test('API answers are HTTPS only too', async () => {
    const response = await handle(ask('/api/health'), memoryServices());
    expect(response.headers.get('strict-transport-security')).toBe('max-age=31536000');
  });
});

describe('reports', () => {
  const report = (body, type = 'application/csp-report') => handle(ask('/api/csp-report', { method: 'POST', headers: { 'content-type': type }, body: JSON.stringify(body) }), memoryServices());
  const lines = () => logs.mock.calls.map(([line]) => JSON.parse(line)).filter((l) => l.event === 'csp');

  test('logs what was blocked, without full addresses', async () => {
    const res = await report({ 'csp-report': { 'document-uri': 'https://pokefire.app/p/secretlink?x=1', 'effective-directive': 'img-src', 'blocked-uri': 'https://evil.example/a/b.png?token=1' } });
    expect(res.status).toBe(204);
    expect(lines()).toEqual([{ event: 'csp', directive: 'img-src', blocked: 'https://evil.example', file: null, page: '/p/:id' }]);
  });

  test('reads the Reporting API’s shape, and shrugs at nonsense', async () => {
    await report([{ type: 'csp-violation', body: { documentURL: 'https://pokefire.app/', effectiveDirective: 'script-src-elem', blockedURL: 'inline' } }], 'application/reports+json');
    expect((await report('not a report')).status).toBe(204);
    expect(lines()).toEqual([{ event: 'csp', directive: 'script-src-elem', blocked: 'inline', file: null, page: '/' }]);
  });
});
