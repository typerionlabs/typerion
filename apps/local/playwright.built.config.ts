import {defineConfig, devices} from '@playwright/test';

import type {ListingOptions} from './e2e/test.fixture.ts';
import base, {BASE_URL, BUILT_APP_SPECS, DESKTOP, E2E_PORT} from './playwright.config.ts';

/*
 * Config.
 */

export default defineConfig<ListingOptions>({
  ...base,
  // Dev dependency warming requests source modules that the built app does not serve.
  globalSetup: undefined,
  use: {...base.use, listingDelivery: 'held'},
  testMatch: [...BUILT_APP_SPECS, '**/servers.spec.ts', '**/layoutStability.spec.ts'],
  projects: [
    DESKTOP,
    {
      name: 'firefox',
      testMatch: ['**/copiedResults.spec.ts', '**/saveStatus.spec.ts'],
      use: devices['Desktop Firefox']
    },
    {
      name: 'phone',
      testMatch: [
        '**/about.spec.ts',
        '**/copiedResults.spec.ts',
        '**/dialogPreparation.spec.ts',
        '**/partLoading.spec.ts'
      ],
      use: {...DESKTOP.use, viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true}
    }
  ],
  webServer: {
    command: `bun run --cwd ../../packages/runtime build && bun run build --outDir dist/e2e-built/${E2E_PORT} && bun run preview --outDir dist/e2e-built/${E2E_PORT} --port ${E2E_PORT}`,
    url: BASE_URL,
    reuseExistingServer: false,
    stdout: 'pipe',
    timeout: 120_000
  }
});
