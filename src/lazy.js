// Pages that load when they're first needed, so the app itself starts sooner.
import { lazy } from 'react';

const loaders = [];

export function lazyPage(load) {
  loaders.push(load);
  return lazy(load);
}

/** Fetches every page ahead of time, so opening one is instant. Call once the app is up. */
export const preloadPages = () => loaders.forEach((load) => load().catch(() => {}));
