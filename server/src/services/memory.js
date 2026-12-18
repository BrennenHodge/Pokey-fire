// Services for tests: everything in memory, nothing on the network.
// `assets` maps a path to its text; any service can be replaced through `overrides`.
import { DatabaseSync } from 'node:sqlite';
import { localServices } from './local.js';

export function memoryServices({ vars = {}, assets = {}, ...overrides } = {}) {
  const asset = async (path) => (path in assets ? new Response(assets[path]) : new Response(null, { status: 404 }));
  return { ...localServices({ open: () => new DatabaseSync(':memory:'), vars, asset }), ...overrides };
}
