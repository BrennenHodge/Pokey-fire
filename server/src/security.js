// Security headers for the app's pages. The static files get them from public/_headers, plus a
// Content-Security-Policy-Report-Only that scripts/stamp-build.mjs writes into dist/_headers after a build;
// pages the Worker sends itself (shared portfolios, the app at /signin and other addresses) get them here.
import { createHash } from 'node:crypto';

/** On every answer: HTTPS only from now on, and the rules the browser enforces today. */
export const BASE_HEADERS = {
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
};

export const PAGE_HEADERS = {
  ...BASE_HEADERS,
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(self), microphone=(), geolocation=()',
  'content-security-policy': "base-uri 'self'; object-src 'none'; form-action 'self'; frame-ancestors 'none'",
};

// Where the app's pictures come from (also server/src/portfolios.js).
const IMAGES = 'https://assets.tcgdex.net https://tcgplayer-cdn.tcgplayer.com';
// Buying Pro on the web (src/billing.js): RevenueCat, and Stripe's payment form.
const BILLING = 'https://api.revenuecat.com https://e.revenue.cat https://api.stripe.com';
const STRIPE = 'https://js.stripe.com https://hooks.stripe.com';

/** The hashes of a page's inline scripts, the only scripts allowed that aren't files of the site. */
export function inlineScriptHashes(html) {
  // A script with a src, or JSON data (type="application/json"), isn't run as an inline script.
  return [...String(html).matchAll(/<script(?![^>]*\bsrc=)(?![^>]*type="application\/json")[^>]*>([\s\S]*?)<\/script>/g)].map(
    ([, code]) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`
  );
}

/**
 * The full policy, for a page with this HTML. Report-only for now: a browser logs what breaks it, and sends
 * that to /api/csp-report, so it can be enforced once the reports are quiet.
 * 'wasm-unsafe-eval' is for the scanner (ONNX Runtime); styles are inline because React Native Web writes them.
 */
export function contentSecurityPolicy(html) {
  return [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval' https://js.stripe.com ${inlineScriptHashes(html).join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${IMAGES} https://*.stripe.com`,
    "font-src 'self' data:",
    `connect-src 'self' ${IMAGES} ${BILLING}`,
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    `frame-src ${STRIPE}`,
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self'",
    'report-uri /api/csp-report',
  ].join('; ');
}

/** The headers for a page of the app the Worker sends itself. */
export const pageHeaders = (html) => ({ ...PAGE_HEADERS, 'content-security-policy-report-only': contentSecurityPolicy(html) });
