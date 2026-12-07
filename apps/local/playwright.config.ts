import {fileURLToPath} from 'node:url';

import {defineConfig, devices} from '@playwright/test';
import {readE2ePort} from '@typerionlabs/config/testPorts';

/*
 * Constants.
 */

/**
 * Apart from the dev server's own port by default, so a spec runs beside it. Its sandboxes take the next
 * port. `TYPERION_E2E_PORT` moves both, so sessions can run specs at once.
 */
export const E2E_PORT = readE2ePort(process.env);

export const BASE_URL = `http://127.0.0.1:${E2E_PORT}`;

/**
 * Chromium itself rather than its headless shell, which keeps every frame in the page's process, as no
 * browser a reader uses does.
 */
const CHROMIUM = {...devices['Desktop Chrome'], channel: 'chromium'};

/** Desktop Chromium, which every config runs its own specs on. */
export const DESKTOP = {name: 'desktop', use: CHROMIUM};

/**
 * Latency, first-load budgets and code chunk timing use the built app, never the dev server's dependency
 * warming or its unbundled source modules.
 */
export const BUILT_APP_SPECS = [
  '**/about.spec.ts',
  '**/copiedResults.spec.ts',
  '**/largeNotebook.spec.ts',
  '**/firstLoad.spec.ts',
  '**/saveStatus.spec.ts',
  '**/modifierKeys.spec.ts',
  '**/dialogPreparation.spec.ts',
  '**/partLoading.spec.ts'
];

/** Runs only with the shared runtime files origin set, on a config of its own. */
export const RUNTIME_FILES_SPEC = '**/runtimeFiles.spec.ts';

/** Native-language startup can contend with another run. Latency assertions stay in `@timing` tests. */
const ASSERTION_WAIT_MS = 30_000;

/** A long interpreter startup budget must not leave page actions waiting for the whole test. */
const ACTION_WAIT_MS = 30_000;

/*
 * Config.
 */

export default defineConfig({
  testDir: 'e2e',
  outputDir: `dist/e2e/${E2E_PORT}`,
  expect: {timeout: ASSERTION_WAIT_MS},
  globalSetup: './e2e/globalSetup.ts',
  reporter: [['list'], [fileURLToPath(new URL('./e2e/testAssets.reporter.ts', import.meta.url))]],
  // Each browser's first check loads the checker's WebAssembly.
  timeout: 90_000,
  use: {baseURL: BASE_URL, trace: 'retain-on-failure', actionTimeout: ACTION_WAIT_MS},
  projects: [
    {...DESKTOP, testIgnore: ['**/*.touch.spec.ts', ...BUILT_APP_SPECS, RUNTIME_FILES_SPEC]},
    {
      name: 'firefox',
      testMatch: [
        'editorStatus.spec.ts',
        'legendMatrix.spec.ts',
        'chartLegends.spec.ts',
        'dependencies.spec.ts',
        'executionAnnouncements.spec.ts',
        'epicycles.spec.ts',
        'densePictures.spec.ts',
        'notebookDeletion.spec.ts',
        'libraryNotebooks.spec.ts',
        'sidebarPeek.spec.ts',
        'sidebarResize.spec.ts',
        'heroGeometry.spec.ts'
      ],
      use: {...devices['Desktop Firefox']}
    },
    {
      name: 'firefox-phone',
      testMatch: ['dependencies.spec.ts'],
      use: {...devices['Desktop Firefox'], viewport: {width: 390, height: 844}, hasTouch: true}
    },
    {
      name: 'webkit',
      testMatch: [
        'legendMatrix.spec.ts',
        'editorStatus.spec.ts',
        'chartLegends.spec.ts',
        'executionAnnouncements.spec.ts',
        'checkerRecovery.spec.ts',
        'chartDetails.spec.ts',
        'graphics.spec.ts',
        'chartZoom.spec.ts',
        'nativeChartPicks.spec.ts',
        'plotlyPicks.spec.ts',
        'mapPicks.spec.ts',
        'layoutStability.spec.ts',
        'heroGeometry.spec.ts',
        'dependencies.spec.ts',
        'editorPlace.spec.ts',
        'testAssets.spec.ts',
        'sidebarPeek.spec.ts',
        'sidebarResize.spec.ts',
        // Without scroll anchoring, a linked definition's cell stays put only as the page holds it.
        'linkedDefinition.spec.ts'
      ],
      use: {...devices['Desktop Safari']}
    },
    // The servers' answers and what a run computes don't depend on the screen, so a phone runs only
    // the pages, and never loads Pyodide and webR a second time.
    {
      name: 'phone',
      testIgnore: [
        'servers.spec.ts',
        // They set each window width they check themselves.
        'pictureHandover.spec.ts',
        'densePictures.spec.ts',
        'sidebarPeek.spec.ts',
        'libraryServer.spec.ts',
        // Catalog results, keyboard chart marks and network recovery do not depend on a viewport.
        'libraryNotebooks.spec.ts',
        'nativeChartMarks.spec.ts',
        'packageLoad.spec.ts',
        'libraryLoad.spec.ts',
        'notebookImports.spec.ts',
        'chartFont.spec.ts',
        'chartZoom.spec.ts',
        'nativeChartPicks.spec.ts',
        'plotlyPicks.spec.ts',
        'mapPicks.spec.ts',
        'runScheduling.spec.ts',
        'barOverflow.spec.ts',
        'largeTable.spec.ts',
        'nativePackages.spec.ts',
        'nativePackageLoad.spec.ts',
        'checkerRecovery.spec.ts',
        'runaway.spec.ts',
        'testAssets.spec.ts',
        'notebookDeletion.spec.ts',
        // A recorder is one desktop Chromium.
        'recording.spec.ts',
        'legendMatrix.spec.ts',
        // A resting pointer, F12 and F2 are a desktop's. A touch
        // screen reaches them by the cursor hover's buttons.
        'sqlSymbols.spec.ts',
        ...BUILT_APP_SPECS,
        RUNTIME_FILES_SPEC
      ],
      use: {...CHROMIUM, viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true}
    }
  ],
  webServer: {
    command: `bun run dev --port ${E2E_PORT}`,
    url: `${BASE_URL}/`,
    reuseExistingServer: false,
    // Shows a dependency Vite optimizes mid-run, which reloads the page under a spec.
    stdout: 'pipe',
    timeout: 120_000
  }
});
