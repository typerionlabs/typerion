import {defineConfig} from 'vite-plus';
import {playwright} from 'vite-plus/test/browser-playwright';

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
  optimizeDeps: {include: ['@typerionlabs/compiler > acorn', '@typerionlabs/format > es-module-lexer/js']},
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
          // A test page on another site than the sandbox's `*.localhost`, as an app must be.
          api: {host: '127.0.0.1'},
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
