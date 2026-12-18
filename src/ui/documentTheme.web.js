// The parts of the theme that live outside React: the page background, the browser's own controls
// and the colour of the browser or status bar.

// Also read by the script in public/index.html, which runs before anything is drawn.
const KEY = 'pf-theme';

/** The theme chosen on this device, or null to follow the system. Readable before the database opens. */
export function savedTheme() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function saveTheme(theme) {
  try {
    if (theme === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch {
    // Private browsing: the theme still applies, it just isn't there before the first paint next time.
  }
}

const bar = () => document.querySelector('meta[name="theme-color"]');

/** Colours the browser bar, and returns a function that puts the old colour back. */
export function paintBrowserBar(color) {
  const meta = bar();
  const before = meta.content;
  meta.content = color;
  return () => {
    meta.content = before;
  };
}

export function paintDocument(color, dark) {
  const root = document.documentElement;
  root.style.backgroundColor = color;
  root.style.colorScheme = dark ? 'dark' : 'light';
  bar().content = color;
}
