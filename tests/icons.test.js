import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// Words the code uses for something else that are also icons' names.
const OTHER_WORDS = ['cellular', 'resize'];

const at = (path) => new URL(`../${path}`, import.meta.url);
const json = (path) => JSON.parse(readFileSync(at(path), 'utf8'));

// If this fails, an icon was added: run python scripts/build-icons.py, then put the new file's name in public/index.html.
it('has every icon the app uses in its icon font', () => {
  const all = json('node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json');
  const ours = json('src/ui/icons/icons.json');
  const missing = new Set();
  for (const file of readdirSync(at('src'), { recursive: true })) {
    if (!file.endsWith('.js')) continue;
    for (const [, word] of readFileSync(at(`src/${file.replaceAll('\\', '/')}`), 'utf8').matchAll(/['"]([a-z0-9-]+)['"]/g)) if (word in all && !(word in ours) && !OTHER_WORDS.includes(word)) missing.add(word);
  }
  expect([...missing]).toEqual([]);
});
