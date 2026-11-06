import {defineConfig} from 'vite-plus';
import {playwright} from 'vite-plus/test/browser-playwright';

/*
 * Config.
 */

export default defineConfig({
  // Bundled before the first test loads, since a dependency found mid-run reloads the page under it.
  optimizeDeps: {include: ['valibot', '@typerionlabs/format > es-module-lexer/js']},
  test: {
    include: ['src/**/*.test.ts'],
    globalSetup: ['./globalSetup.ts'],
    // The test page, at a known origin the sandbox's server allows, on a host that shares no cookies
    // with the sandbox's `sandbox.localhost`.
    api: {host: '127.0.0.1', port: 63316, strictPort: true},
    browser: {
      enabled: true,
      provider: playwright(),
      headless: true,
      screenshotFailures: false,
      // WebKit, since Safari runs a frame in the app's own process, and a stuck runtime freezes the tab.
      instances: [{browser: 'chromium'}, {browser: 'webkit'}]
    }
  }
});
