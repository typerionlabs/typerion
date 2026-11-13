import {defineConfig} from '@playwright/test';

import base, {BUILT_APP_SPEC} from './playwright.config.ts';

/*
 * Constants.
 */

const BASE_URL = base.use?.baseURL;
if (BASE_URL === undefined) {
  throw new Error('The built app needs the local Playwright base URL.');
}
const APP_PORT = new URL(BASE_URL).port;
const DESKTOP = base.projects?.find(project => project.name === 'desktop');
if (DESKTOP === undefined) {
  throw new Error('The built app needs the desktop Chromium project.');
}

/*
 * Config.
 */

export default defineConfig({
  ...base,
  // Dev dependency warming requests source modules that the built app does not serve.
  globalSetup: undefined,
  testMatch: [BUILT_APP_SPEC, '**/servers.spec.ts'],
  projects: [{...DESKTOP, testIgnore: []}],
  webServer: {
    command: `bun run --cwd ../../packages/runtime build && bun run build && bun run preview --port ${APP_PORT}`,
    url: BASE_URL,
    reuseExistingServer: false,
    stdout: 'pipe',
    timeout: 120_000
  }
});
