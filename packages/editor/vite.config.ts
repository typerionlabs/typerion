import {fileURLToPath} from 'node:url';

import {cacheTestAssets, reportTestAssets} from '@typerionlabs/config/testAssets';
import {FUNCTIONAL_TESTS} from '@typerionlabs/config/testing';
import {readEditorTestPort} from '@typerionlabs/config/testPorts';
import type {Route} from 'playwright';
import {defineConfig, searchForWorkspaceRoot} from 'vite-plus';
import {playwright} from 'vite-plus/test/browser-playwright';
import type {BrowserCommandContext} from 'vitest/node';

import {createDeferred} from '#/async.fixture.ts';
import type {PythonPrestartScope, ViewFrameReading} from '#/runtimePage.fixture.tsx';

/*
 * Constants.
 */

const PACKAGE_ROOT = fileURLToPath(new URL('.', import.meta.url));
const TEST_PAGE_PORT = readEditorTestPort(process.env);

/** Hoisting can place KaTeX's stylesheet and its fonts outside the test workspace. */
const KATEX_DIST_DIR = fileURLToPath(new URL('./', import.meta.resolve('katex/dist/katex.min.css')));

const PYTHON_PRESTART_NOISE_URL = 'https://types.example.test/prestart-unrelated.d.ts';
const pythonPrestart: {urls: readonly string[]; stop: (() => void) | undefined} = {
  urls: [],
  stop: undefined
};

/** The few suites WebKit also runs, each where WebKit can differ from Chromium. */
const WEBKIT_SUITES = [
  // Display frame gestures, redraws and focus must follow both engines' frame rules.
  'src/DisplayFrame.test.tsx',
  'src/cellRuntimeView.test.tsx',
  'src/ChartData.test.tsx',
  'src/RecordedHeight.test.tsx',
  // Phone table geometry depends on each engine's intrinsic sizing and footer wrapping.
  'src/DataTable.test.tsx',
  'src/RowSelection.test.tsx',
  // A menu's focus and dismissal follow each engine's own focus rules.
  'src/NotebookMenu.test.tsx',
  // Phones hand the early drawer over in WebKit, whose focus may leave an element as it turns inert.
  'src/AppShell.handoff.test.tsx',
  // Whether `inert` stops an editor that already has focus from taking a key is the engine's.
  'src/lib/typingRegion.browser.test.tsx',
  // Where a tooltip lands depends on how each engine places a positioned element in its parent.
  'src/cellEditorView.test.ts',
  // Whether a pre takes a click's focus and hears its keys before the editor loads is the engine's.
  'src/standInTyping.browser.test.tsx',
  // Demand-driven editors hand native focus from their stand-ins to CodeMirror.
  'src/CellEditor.browser.test.tsx',
  'src/editorStatus.browser.test.tsx',
  // Hero fields and their read-only lines must keep identical fractional geometry.
  'src/NotebookHero.test.tsx',
  'src/PageHeading.test.tsx',
  'src/CellView.test.tsx',
  'src/CellView.loading.test.tsx',
  'src/DraftPage.browser.test.tsx',
  'src/DraftPending.browser.test.tsx',
  'src/DependenciesPanel.browser.test.tsx',
  'src/NotebookView.test.tsx',
  'src/EditorPlaceProvider.browser.test.tsx',
  // Native intersections admit source and reader rows before either engine scrolls them into view.
  'src/lib/nearScreen.test.ts',
  'src/NotebookArticle.browser.test.tsx'
];

/** These suites must work without browser globals, including the file-naming helper. */
const NODE_SUITES = [
  'src/DraftPage.test.tsx',
  'src/EditorPlaceProvider.test.ts',
  'src/LibraryPage.test.tsx',
  'src/PageHeading.server.test.tsx',
  'src/dataGrid.test.ts',
  'src/enginePrestart.test.ts',
  'src/gridVim.test.ts',
  'src/dotWorkerClient.test.ts',
  'src/draftFollow.test.ts',
  'src/draftReadiness.test.ts',
  'src/dependencyRows.test.ts',
  'src/checkedDependencies.test.ts',
  'src/draftReplacement.test.ts',
  'src/draftSaver.test.ts',
  'src/versionCapture.test.ts',
  'src/versionThinning.test.ts',
  'src/historyDates.test.ts',
  'src/host.fixture.test.ts',
  'src/notebookText.test.ts',
  'src/otherNotebook.test.ts',
  'src/readerPreparation.test.ts',
  'src/savedInstall.test.ts',
  'src/ReadCodeBlock.server.test.tsx',
  'src/state/cells.test.ts',
  'src/state/check.test.ts',
  'src/state/dependencies.test.ts',
  'src/state/text.test.ts',
  'src/rLanguage.test.ts',
  'src/mermaidLanguage.test.ts',
  'src/dotLanguage.test.ts',
  'src/linkedDefinition.test.ts',
  'src/r/rPackageChecks.test.ts',
  'src/rTableLanguage.test.ts',
  'src/runPlan.test.ts',
  'src/runOrderings.test.ts',
  'src/runStates.test.ts',
  'src/runAnnouncer.test.ts',
  'src/lib/runAnnouncerLoad.test.ts',
  'src/lib/notebookList.test.ts',
  'src/lib/sidebarBootstrap.test.ts',
  'src/lib/sidebarPreference.test.ts',
  'src/recordedRun.test.ts',
  'src/recordedTables.test.ts',
  'src/recordingCells.test.ts',
  'src/runStore.test.ts',
  'src/cellStatus.test.ts',
  'src/checkLine.test.ts',
  'src/runtimeDependencies.test.ts',
  'src/schemas/readerBuild.test.ts',
  'src/lib/cellAnchor.test.ts',
  'src/lib/pageReload.test.ts',
  'src/lib/pageTitle.test.ts',
  'src/readerPage.test.ts',
  'src/sqlCompletion.test.ts',
  'src/runRecordings.test.ts',
  'src/textValues.test.ts',
  'src/textUrls.test.ts',
  'src/workedCell.test.ts',
  'src/ArticleProse.server.test.tsx',
  'src/lib/draftText.test.ts',
  'src/lib/notebookDownload.test.ts',
  'src/lib/sourceCoordinates.test.ts',
  'src/rNamespaceCompletions.test.ts',
  'src/rSessionLanguage.test.ts',
  'src/frameCompletion.test.ts',
  'src/useTableFreeze.test.ts',
  'src/standInTyping.test.ts',
  'src/sandboxPagesBuild.test.ts',
  'src/readCodeHighlight.test.ts',
  'src/readerSession.test.ts'
];

/** Suites that run on a touch screen, in a browser that has been one since it started. */
const TOUCH_SUITES = 'src/**/*.touch.test.{ts,tsx}';

/*
 * Config.
 */

export default defineConfig({
  // The browser suites run cells in the runtime's pages, built first and cached.
  run: {tasks: {suites: {command: 'vp test', dependsOn: ['@typerionlabs/runtime#build']}}},
  server: {fs: {allow: [searchForWorkspaceRoot(PACKAGE_ROOT), KATEX_DIST_DIR]}},
  // Bundled before the first test loads, since a dependency found mid-run reloads the page under it.
  optimizeDeps: {
    include: [
      'storybook/internal/csf',
      'storybook/preview-api',
      '@codemirror/lang-markdown',
      '@codemirror/legacy-modes/mode/r',
      '@viz-js/viz',
      'dompurify',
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
      '@typerionlabs/format > es-module-lexer/js',
      '@typerionlabs/format > katex'
    ]
  },
  test: {
    ...FUNCTIONAL_TESTS,
    projects: [
      {
        extends: true,
        test: {name: 'node', include: NODE_SUITES, execArgv: ['--experimental-vm-modules']}
      },
      {
        extends: true,
        test: {
          name: 'browser',
          include: ['src/**/*.test.{ts,tsx}'],
          exclude: NODE_SUITES,
          setupFiles: ['@typerionlabs/config/testAssetSetup', './browserSetup.ts'],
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
            commands: {
              cacheTestAssets,
              reportTestAssets,
              waitForRuntimeIdle,
              readViewFrame,
              readDisplayRequests,
              watchPythonPrestart,
              requestPythonPrestartNoise,
              requestPythonPrestartSibling,
              readPythonPrestart,
              stopPythonPrestart
            },
            headless: true,
            instances: [
              {
                browser: 'chromium',
                name: 'chromium',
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
              {browser: 'webkit', name: 'webkit', include: WEBKIT_SUITES},
              {
                browser: 'firefox',
                name: 'firefox',
                include: [
                  'src/CellView.loading.test.tsx',
                  'src/editorStatus.browser.test.tsx',
                  'src/DisplayFrame.test.tsx',
                  'src/DependenciesPanel.browser.test.tsx',
                  'src/languageFeatures.test.tsx',
                  'src/RecordedHeight.test.tsx',
                  'src/SaveStatus.test.tsx',
                  'src/DraftPending.browser.test.tsx',
                  'src/LibraryIndex.test.tsx'
                ]
              }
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

/** @sideEffect Waits for the engine's actual scheduler, rather than its last rendered cell header. */
async function waitForRuntimeIdle({iframe}: BrowserCommandContext): Promise<void> {
  await iframe
    .locator('iframe[title="Notebook runtime"]')
    .contentFrame()
    .locator('html[data-runtime-state="idle"]')
    .waitFor({state: 'attached'});
}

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

/** @sideEffect Reads native display-frame requests, including child-library fetches. */
async function readDisplayRequests({page}: BrowserCommandContext, since: number): Promise<readonly string[]> {
  return (await page.requests())
    .filter(request => request.timing().startTime >= since)
    .filter(
      request => request.url().includes('/display.html') || request.frame().url().includes('/display.html')
    )
    .map(request => request.url());
}

/** @sideEffect Records the selected page's interpreter requests without discarding duplicates. */
async function watchPythonPrestart(
  command: BrowserCommandContext,
  coreFiles: readonly string[]
): Promise<PythonPrestartScope> {
  const {page} = command;
  stopPythonPrestart();
  pythonPrestart.urls = [];
  const names = new Set(coreFiles);
  const note = (request: {url: () => string}): void => {
    const url = request.url();
    const {protocol, pathname} = new URL(url);
    const name = pathname.slice(pathname.lastIndexOf('/') + 1);
    if ((protocol === 'http:' || protocol === 'https:') && names.has(name)) {
      pythonPrestart.urls = [...pythonPrestart.urls, url];
    }
  };
  page.on('request', note);
  pythonPrestart.stop = () => {
    page.off('request', note);
  };
  return {pageUrl: page.url(), testFrameUrl: (await command.frame()).url()};
}

/** @sideEffect Fulfills one unrelated request locally and removes its route before native startup. */
async function requestPythonPrestartNoise({page}: BrowserCommandContext): Promise<string> {
  const observed = createDeferred<string>();
  const answer = async (route: Route): Promise<void> => {
    observed.resolve(route.request().url());
    await route.fulfill({
      status: 200,
      headers: {'Access-Control-Allow-Origin': '*'},
      body: 'export {};'
    });
  };
  await page.route(PYTHON_PRESTART_NOISE_URL, answer);
  try {
    await page.evaluate(async url => {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error('The unrelated prestart request did not finish.');
      }
    }, PYTHON_PRESTART_NOISE_URL);
    return await observed.promise;
  } finally {
    await page.unroute(PYTHON_PRESTART_NOISE_URL, answer);
  }
}

/** @sideEffect Fetches a real pin from a sibling page and closes it even when the request fails. */
async function requestPythonPrestartSibling({page}: BrowserCommandContext, url: string): Promise<void> {
  const sibling = await page.context().newPage();
  try {
    await Promise.all([
      sibling.waitForRequest(url),
      sibling.evaluate(async resource => {
        const response = await fetch(resource);
        if (!response.ok) {
          throw new Error(`The sibling interpreter request failed: ${response.status}.`);
        }
        await response.arrayBuffer();
      }, url)
    ]);
  } finally {
    await sibling.close();
  }
}

function readPythonPrestart(): readonly string[] {
  return pythonPrestart.urls;
}

/** @sideEffect Removes the selected page's request observer. */
function stopPythonPrestart(): void {
  pythonPrestart.stop?.();
  pythonPrestart.stop = undefined;
}
