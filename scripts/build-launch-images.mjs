// The pictures an iPhone or iPad shows while the Home Screen app starts: the same flame on the same background
// as the page's own splash (public/index.html), so the start looks like one smooth step, in light and dark.
// Writes public/icons/launch/*.png and the <link> tags between the launch-images markers in public/index.html.
//   node scripts/build-launch-images.mjs <folder with node_modules/playwright>
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const [playwrightDir] = process.argv.slice(2);
if (!playwrightDir) throw new Error('Usage: node scripts/build-launch-images.mjs <folder with node_modules/playwright>');
const { chromium } = createRequire(path.join(playwrightDir, 'x.js'))('playwright');

const root = new URL('../', import.meta.url);
const out = new URL('public/icons/launch/', root);
const pagePath = new URL('public/index.html', root);

// Screen sizes in CSS pixels and pixel ratios, portrait, newest first.
const SCREENS = [
  [440, 956, 3], // iPhone 16 Pro Max
  [402, 874, 3], // iPhone 16 Pro
  [430, 932, 3], // iPhone 14 Pro Max to 16 Plus
  [393, 852, 3], // iPhone 14 Pro to 16
  [428, 926, 3], // iPhone 12 Pro Max to 14 Plus
  [390, 844, 3], // iPhone 12 to 14
  [375, 812, 3], // iPhone X to 13 mini
  [414, 896, 3], // iPhone XS Max, 11 Pro Max
  [414, 896, 2], // iPhone XR, 11
  [414, 736, 3], // iPhone 8 Plus
  [375, 667, 2], // iPhone SE, 8
  [1024, 1366, 2], // iPad Pro 12.9"
  [834, 1194, 2], // iPad Pro 11"
  [820, 1180, 2], // iPad Air
  [810, 1080, 2], // iPad 10.2"
  [744, 1133, 2], // iPad mini
];
// The colours and flame of public/index.html's splash.
const THEMES = { dark: '#0c0d10', light: '#f5f6f8' };
const html = readFileSync(pagePath, 'utf8');
const flame = html.match(/<svg id="splash"[\s\S]*?<\/svg>/)[0].replace(' id="splash"', '');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
// Playwright's own Chromium if it's installed, or else Edge, which every Windows computer has.
const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'msedge' }));
const links = [];
for (const [theme, background] of Object.entries(THEMES)) {
  for (const [width, height, ratio] of SCREENS) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: ratio });
    await page.setContent(`<body style="margin:0;height:100vh;display:flex;background:${background}"><div style="margin:auto;display:flex">${flame}</div></body>`);
    const name = `${theme}-${width * ratio}x${height * ratio}.png`;
    await page.screenshot({ path: path.join(out.pathname.replace(/^\/(\w:)/, '$1'), name) });
    await page.close();
    // Dark first: a phone in dark mode stops at it, and one that ignores the colour scheme goes on to the light one.
    const scheme = theme === 'dark' ? ' and (prefers-color-scheme: dark)' : '';
    const media = `(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${ratio}) and (orientation: portrait)${scheme}`;
    links.push(`    <link rel="apple-touch-startup-image" media="${media}" href="/icons/launch/${name}" />`);
  }
}
await browser.close();

const START = '    <!-- launch-images: made by scripts/build-launch-images.mjs -->';
const END = '    <!-- /launch-images -->';
const block = [START, ...links, END].join('\n');
const updated = html.includes(START)
  ? html.replace(new RegExp(`${START.trim()}[\\s\\S]*?${END.trim()}`), block.trim())
  : html.replace('    <meta name="apple-mobile-web-app-status-bar-style" content="default" />\n', (line) => `${line}${block}\n`);
writeFileSync(pagePath, updated);
console.log(`${links.length} launch images in public/icons/launch`);
