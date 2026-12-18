import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { assetVersions, source } from '../scripts/asset-versions.mjs';

test('src/assetVersions.js matches the files (run node scripts/asset-versions.mjs)', () => {
  expect(readFileSync(new URL('../src/assetVersions.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')).toBe(source(assetVersions()));
});
