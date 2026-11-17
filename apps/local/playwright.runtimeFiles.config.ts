import {defineConfig} from '@playwright/test';

import {RUNTIME_FILES_ORIGIN, UNSET_APP_PORT, UNSET_APP_URL} from './e2e/runtimeFiles.fixture.ts';
import base, {BASE_URL, DESKTOP, E2E_PORT, RUNTIME_FILES_SPEC} from './playwright.config.ts';

/*
 * Config.
 */

/** The app with the shared runtime files origin set, which every other spec runs without, and one without. */
export default defineConfig({
  ...base,
  testMatch: [RUNTIME_FILES_SPEC],
  projects: [DESKTOP],
  webServer: [
    {
      command: `bun run dev --port ${E2E_PORT}`,
      url: BASE_URL,
      env: {VITE_RUNTIME_FILES_ORIGIN: RUNTIME_FILES_ORIGIN},
      reuseExistingServer: false,
      stdout: 'pipe',
      timeout: 120_000
    },
    // The same app with the origin unset, the path every notebook takes today. Vite alone, since the
    // first server's start has built the runtime's pages, and a second build beside it would race it.
    {
      command: `bunx vp dev --port ${UNSET_APP_PORT}`,
      url: UNSET_APP_URL,
      env: {VITE_RUNTIME_FILES_ORIGIN: ''},
      reuseExistingServer: false,
      stdout: 'pipe',
      timeout: 120_000
    }
  ]
});
