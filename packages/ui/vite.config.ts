import {defineConfig} from 'vite-plus';
import {playwright} from 'vite-plus/test/browser-playwright';

/*
 * Config.
 */

export default defineConfig({
  // React Aria's virtualizer reads this under a test `NODE_ENV`, and without it draws every row, as
  // for a DOM with no layout. A real browser lays rows out, so tests see the window a reader does.
  define: {'process.env.VIRT_ON': JSON.stringify('on')},
  // Bundled before the first test loads, since a dependency found mid-run reloads the page under it.
  optimizeDeps: {include: ['react-dom/server']},
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    // One file at a time: files share the browser's one pointer and keyboard, so a hover or drag in
    // one file lands in another's page when they run together, as a first run's order lets them.
    fileParallelism: false,
    browser: {
      enabled: true,
      provider: playwright(),
      headless: true,
      instances: [{browser: 'chromium'}]
    }
  }
});
