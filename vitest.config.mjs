import { fileURLToPath } from 'node:url';
import { transformWithOxc } from 'vite';
import { defineConfig } from 'vitest/config';

// The app is plain .js with JSX in it, which Vite only expects in .jsx files.
const jsxInJs = {
  name: 'jsx-in-js',
  enforce: 'pre',
  transform(code, id) {
    const file = id.split('?')[0];
    if (file.includes('/node_modules/') || !/\/(src\/.*|App)\.js$/.test(file)) return null;
    return transformWithOxc(code, file, { lang: 'jsx', jsx: { runtime: 'automatic' } });
  },
};

export default defineConfig({
  plugins: [jsxInJs],
  resolve: {
    alias: [{ find: /^react-native$/, replacement: fileURLToPath(new URL('./node_modules/react-native-web', import.meta.url)) }],
    // Like Metro does for the web build, pick thing.web.js over thing.js.
    extensions: ['.web.js', '.mjs', '.js', '.json'],
  },
  test: { environment: 'node', include: ['tests/**/*.test.js'] },
});
