import {defineConfig} from 'vite-plus';
import {playwright} from 'vite-plus/test/browser-playwright';

import {TEST_PAGE_PORT} from '#/sandbox.fixture.ts';

/*
 * Constants.
 */

/**
 * Suites that server-render a page in Node, where a page that reaches for `window` fails. Every other
 * suite runs in a real browser, with its storage, focus and layout.
 */
const SERVER_SUITES = ['src/DraftPage.test.tsx'];

/*
 * Config.
 */

export default defineConfig({
  // Bundled before the first test loads, since a dependency found mid-run reloads the page under it.
  optimizeDeps: {
    include: [
      '@typerionlabs/compiler > acorn',
      '@typerionlabs/compiler > ky',
      '@typerionlabs/format > es-module-lexer/js'
    ]
  },
  test: {
    projects: [
      {
        extends: true,
        test: {name: 'node', include: SERVER_SUITES}
      },
      {
        extends: true,
        test: {
          name: 'browser',
          include: ['src/**/*.test.{ts,tsx}'],
          exclude: SERVER_SUITES,
          // One file at a time: files share the browser's one pointer and keyboard, so a click or key in
          // one file lands in another's page when they run together, as a first run's order lets them.
          fileParallelism: false,
          // A test page on another site than the sandbox's `*.localhost`, as an app must be, at the port
          // the sandbox's server lets frame it.
          api: {host: '127.0.0.1', port: TEST_PAGE_PORT, strictPort: true},
          globalSetup: ['./globalSetup.ts'],
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            instances: [{browser: 'chromium'}]
          }
        }
      }
    ]
  }
});
