// Runs after `expo export` (npm run build:web). Adds the app page's Content-Security-Policy-Report-Only
// to dist/_headers: the policy lists the hashes of the page's inline scripts, as built.
import { readFileSync, writeFileSync } from 'node:fs';
import { contentSecurityPolicy } from '../server/src/security.js';

const dist = new URL('../dist/', import.meta.url);
const html = readFileSync(new URL('index.html', dist), 'utf8');
const policy = contentSecurityPolicy(html);
const headers = readFileSync(new URL('_headers', dist), 'utf8').replace(/\n# Added by scripts\/stamp-build\.mjs[\s\S]*$/, '');
const block = ['/', '/index.html'].map((path) => `${path}\n  Content-Security-Policy-Report-Only: ${policy}\n`).join('\n');
writeFileSync(new URL('_headers', dist), `${headers.trimEnd()}\n\n# Added by scripts/stamp-build.mjs\n${block}`);
console.log(`dist/_headers: Content-Security-Policy-Report-Only with ${policy.match(/'sha256-/g)?.length ?? 0} inline script hashes`);
