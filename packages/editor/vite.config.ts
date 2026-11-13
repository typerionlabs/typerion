import {fileURLToPath} from 'node:url';

import {readEditorTestPort} from '@typerionlabs/config/testPorts';
import {defineConfig, searchForWorkspaceRoot} from 'vite-plus';
import {playwright} from 'vite-plus/test/browser-playwright';
import type {BrowserCommandContext} from 'vitest/node';

import type {ViewFrameReading} from '#/runtimePage.fixture.tsx';

/*
 * Constants.
 */

const PACKAGE_ROOT = fileURLToPath(new URL('.', import.meta.url));
const TEST_PAGE_PORT = readEditorTestPort(process.env);

/** Hoisting can place these stylesheet assets outside the test workspace. */
const KATEX_FONT_DIR = fileURLToPath(new URL('./fonts/', import.meta.resolve('katex/dist/katex.min.css')));

/** The few suites WebKit also runs, each where WebKit can differ from Chromium. */
const WEBKIT_SUITES = [
  // A menu's focus and dismissal follow each engine's own focus rules.
  'src/NotebookMenu.test.tsx',
  // Whether `inert` stops an editor that already has focus from taking a key is the engine's.
  'src/lib/typingRegion.browser.test.tsx',
  // Where a tooltip lands depends on how each engine places a positioned element in its parent.
  'src/cellEditorView.test.ts'
];

/** These suites must work without browser globals, including the file-naming helper. */
const NODE_SUITES = [
  'src/DraftPage.test.tsx',
  'src/EditorPlaceProvider.test.ts',
  'src/LibraryPage.test.tsx',
  'src/PageHeading.server.test.tsx',
  'src/dataGrid.test.ts',
  'src/gridVim.test.ts',
  'src/dotWorkerClient.test.ts',
  'src/draftFollow.test.ts',
  'src/draftReadiness.test.ts',
  'src/draftReplacement.test.ts',
  'src/draftSaver.test.ts',
  'src/host.fixture.test.ts',
  'src/notebookText.test.ts',
  'src/otherNotebook.test.ts',
  'src/readerPreparation.test.ts',
  'src/savedInstall.test.ts',
  'src/ReadCodeBlock.server.test.tsx',
  'src/state/cells.test.ts',
  'src/state/text.test.ts',
  'src/rLanguage.test.ts',
  'src/rPackageChecks.test.ts',
  'src/rTableLanguage.test.ts',
  'src/runPlan.test.ts',
  'src/runStates.test.ts',
  'src/runStore.test.ts',
  'src/cellStatus.test.ts',
  'src/runtimeDependencies.test.ts',
  'src/schemas/readerBuild.test.ts',
  'src/lib/cellAnchor.test.ts',
  'src/lib/pageReload.test.ts',
  'src/lib/pageTitle.test.ts',
  'src/readerPage.test.ts',
  'src/sqlCompletion.test.ts',
  'src/textValues.test.ts',
  'src/textUrls.test.ts',
  'src/workedCell.test.ts',
  'src/TextProse.server.test.tsx',
  'src/lib/draftText.test.ts',
  'src/lib/notebookDownload.test.ts',
  'src/lib/sourceCoordinates.test.ts',
  'src/rNamespaceCompletions.test.ts',
  'src/rSessionLanguage.test.ts',
  'src/useTableFreeze.test.ts',
  'src/sandboxPagesBuild.test.ts'
];

/** Suites that run on a touch screen, in a browser that has been one since it started. */
const TOUCH_SUITES = 'src/**/*.touch.test.{ts,tsx}';

/*
 * Config.
 */

export default defineConfig({
  // The browser suites run cells in the runtime's pages, built first and cached.
  run: {tasks: {suites: {command: 'vp test', dependsOn: ['@typerionlabs/runtime#build']}}},
  server: {fs: {allow: [searchForWorkspaceRoot(PACKAGE_ROOT), KATEX_FONT_DIR]}},
  // Bundled before the first test loads, since a dependency found mid-run reloads the page under it.
  optimizeDeps: {
    include: [
      '@codemirror/lang-markdown',
      '@codemirror/legacy-modes/mode/r',
      '@viz-js/viz',
      'dompurify',
      'katex',
      'markdown-it',
      'mermaid',
      'mermaid > katex',
      'react-dom/client',
      'react-dom/server',
      '@typerionlabs/compiler > acorn',
      '@typerionlabs/runtime > @tanstack/hotkeys',
      '@typerionlabs/compiler > ky',
      '@typerionlabs/compiler > @typerionlabs/python > @lezer/python',
      '@typerionlabs/compiler > @typerionlabs/python > fflate',
      '@typerionlabs/format > es-module-lexer/js'
    ]
  },
  test: {
    projects: [
      {
        extends: true,
        test: {name: 'node', include: NODE_SUITES}
      },
      {
        extends: true,
        test: {
          name: 'browser',
          include: ['src/**/*.test.{ts,tsx}'],
          exclude: NODE_SUITES,
          setupFiles: ['./browserSetup.ts'],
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
            commands: {readViewFrame},
            headless: true,
            instances: [
              {
                browser: 'chromium',
                exclude: [...NODE_SUITES, TOUCH_SUITES],
                // Separate native activation from the headless context's clipboard permission gate.
                provider: playwright({contextOptions: {permissions: ['clipboard-write']}})
              },
              // Touch from the page's first load. On Linux, headless Chromium never gives a page a fine
              // pointer or hover again once it switches to touch, so a switch leaks into later files.
              {
                browser: 'chromium',
                name: 'chromium-touch',
                include: [TOUCH_SUITES],
                provider: playwright({contextOptions: {hasTouch: true}})
              },
              {browser: 'webkit', name: 'webkit', include: WEBKIT_SUITES}
            ]
          }
        }
      }
    ]
  }
});

/*
 * Helpers.
 */

/** @sideEffect Reads the sandbox view through Playwright. */
async function readViewFrame({iframe}: BrowserCommandContext, selector: string): Promise<ViewFrameReading> {
  const frame = iframe.locator(selector);
  const body = frame.contentFrame().locator('body');
  return {
    bodyText: await body.innerText(),
    frameVisible: await frame.isVisible(),
    bodyVisible: await body.isVisible(),
    vegaRectCount: await body.locator('svg .mark-rect.role-mark path').count()
  };
}
