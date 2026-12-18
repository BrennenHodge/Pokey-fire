// What the app asks when it starts: what's switched on, and whether its card list is out of date.
import { budgetLimits } from '../budget.js';
import { identifyProvider } from '../readers/index.js';
import { googleClient } from './account.js';

// Fingerprints of the catalogue files. A missing file can come back as the app's page.
async function dataVersion(services) {
  const { en = null, ja = null } = await (await services.asset('/data/versions.json')).json().catch(() => ({}));
  return { en, ja };
}

async function config({ services, url }) {
  const { vars } = services;
  const body = {
    identify: identifyProvider(vars) !== null,
    affiliate: { tcgplayer: vars.AFFILIATE_TCGPLAYER || null, ebay: vars.AFFILIATE_EBAY || null },
    billing: null,
    google: googleClient(vars, url.hostname), // the client id to sign in with, if that's set up
    dataVersion: await dataVersion(services),
    scansPerDay: budgetLimits(vars).device,
  };
  return [200, body, { 'cache-control': 'public, max-age=300' }];
}

export const routes = [
  { method: 'GET', path: '/api/health', handler: ({ services }) => [200, { ok: true, identify: identifyProvider(services.vars) !== null }] },
  { method: 'GET', path: '/api/config', handler: config },
];
