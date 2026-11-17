import {defineConfig} from '@playwright/test';

import {RUNTIME_FILES_ORIGIN} from './e2e/runtimeFiles.fixture.ts';
import base, {BASE_URL, DESKTOP, E2E_PORT, RUNTIME_FILES_SPEC} from './playwright.config.ts';

/*
 * Config.
 */

/** The app with the shared runtime files origin set, which every other spec runs without. */
export default defineConfig({
  ...base,
  testMatch: [RUNTIME_FILES_SPEC],
  projects: [DESKTOP],
  webServer: {
    command: `bun run dev --port ${E2E_PORT}`,
    url: BASE_URL,
    env: {VITE_RUNTIME_FILES_ORIGIN: RUNTIME_FILES_ORIGIN},
    reuseExistingServer: false,
    stdout: 'pipe',
    // The first start downloads every pinned runtime file.
    timeout: 300_000
  }
});
