// What browsers report when a page breaks its Content-Security-Policy (server/src/security.js). One short
// line per report in the Worker's logs, without the page's full address: link ids are in it.
import { readText, slowDown } from '../http.js';

const MAX_BODY = 16 * 1024;

/** Where something came from, without its path or query: 'inline', 'eval', 'data', or an origin. */
function source(value) {
  const text = String(value ?? '');
  if (!text || /^(inline|eval|wasm-eval|trusted-types-\w+|self)$/.test(text)) return text || null;
  try {
    const url = new URL(text);
    return /^(data|blob):$/.test(url.protocol) ? url.protocol.slice(0, -1) : url.origin;
  } catch {
    return 'other';
  }
}

const page = (value) => {
  try {
    return new URL(String(value)).pathname.replace(/^\/p\/[^/]+/, '/p/:id').slice(0, 60);
  } catch {
    return null;
  }
};

/** Both shapes: report-uri's { "csp-report": {...} } and the Reporting API's [{ type, body }]. */
function violations(body) {
  if (body?.['csp-report']) {
    const r = body['csp-report'];
    return [{ directive: r['effective-directive'] || r['violated-directive'], blocked: r['blocked-uri'], page: r['document-uri'], file: r['source-file'] }];
  }
  return (Array.isArray(body) ? body : [])
    .filter((r) => r?.type === 'csp-violation' && r.body)
    .map(({ body: r }) => ({ directive: r.effectiveDirective, blocked: r.blockedURL, page: r.documentURL, file: r.sourceFile }));
}

async function cspReport({ request, services, ip }) {
  await slowDown(services, 'csp', ip);
  let body = null;
  try {
    body = JSON.parse(await readText(request, MAX_BODY));
  } catch {}
  for (const v of violations(body).slice(0, 5)) {
    console.log(JSON.stringify({ event: 'csp', directive: String(v.directive ?? '').slice(0, 40), blocked: source(v.blocked), file: source(v.file), page: page(v.page) }));
  }
  return new Response(null, { status: 204 });
}

export const routes = [{ method: 'POST', path: '/api/csp-report', handler: cspReport }];
