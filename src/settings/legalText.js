// Reads our own legal pages (public/legal) so they can be shown inside the app. They are the only
// copy of the text, and simple enough to read without a browser: headings, paragraphs and lists.

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': '’', '&nbsp;': ' ' };
const plain = (text) => text.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (e) => ENTITIES[e]);

/** 'Some <strong>bold</strong> text' to [{ text, bold, href }]. */
function inline(html) {
  const parts = [];
  let bold = false;
  let href = null;
  for (const piece of html.split(/(<[^>]+>)/)) {
    if (/^<\/?strong/.test(piece)) bold = piece[1] !== '/';
    else if (/^<\/?a\b/.test(piece)) href = /href="([^"]+)"/.exec(piece)?.[1] ?? null;
    else if (piece && piece[0] !== '<') parts.push({ text: plain(piece), bold, href });
  }
  return parts;
}

/** [{ kind: 'heading' | 'text' | 'item' | 'date', parts }]. The page's title is left out. Throws if this isn't one of our pages. */
export function readLegalPage(html) {
  const main = /<main>([\s\S]*)<\/main>/.exec(html)?.[1];
  if (!main) throw new Error('This page couldn’t be loaded.');
  const blocks = [];
  for (const [, tag, attributes, body] of main.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(h2|p|li)\b([^>]*)>([\s\S]*?)<\/\1>/g)) {
    const kind = tag === 'h2' ? 'heading' : tag === 'li' ? 'item' : /class="date"/.test(attributes) ? 'date' : 'text';
    blocks.push({ kind, parts: inline(body) });
  }
  return blocks;
}

/** The page a link between legal pages opens: '/legal/terms.html#x' is 'terms'. */
export const legalLink = (href) => /^\/legal\/(privacy|terms|about)(?:\.html)?(?:#.*)?$/.exec(href)?.[1] ?? null;
