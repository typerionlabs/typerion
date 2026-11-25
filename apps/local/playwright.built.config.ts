import {defineConfig} from '@playwright/test';

import base, {BASE_URL, BUILT_APP_SPECS, DESKTOP, E2E_PORT} from './playwright.config.ts';

/*
 * Config.
 */

export default defineConfig({
  ...base,
  // Dev dependency warming requests source modules that the built app does not serve.
  globalSetup: undefined,
  testMatch: [...BUILT_APP_SPECS, '**/servers.spec.ts', '**/layoutStability.spec.ts'],
  projects: [DESKTOP],
  webServer: {
    command: `bun run --cwd ../../packages/runtime build && bun run build --outDir dist/e2e-built/${E2E_PORT} && bun run preview --outDir dist/e2e-built/${E2E_PORT} --port ${E2E_PORT}`,
    url: BASE_URL,
    reuseExistingServer: false,
    stdout: 'pipe',
    timeout: 120_000
  }
});
