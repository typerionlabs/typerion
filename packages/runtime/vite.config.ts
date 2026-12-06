import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {basename, dirname, posix} from 'node:path';
import {fileURLToPath} from 'node:url';

import {cacheTestAssets, reportTestAssets} from '@typerionlabs/config/testAssets';
import {FUNCTIONAL_TESTS} from '@typerionlabs/config/testing';
import {readRuntimeTestPort} from '@typerionlabs/config/testPorts';
import {build, defineConfig} from 'vite-plus';
import type {Plugin, Rolldown} from 'vite-plus';
import {playwright} from 'vite-plus/test/browser-playwright';
import type {BrowserCommandContext} from 'vite-plus/test/node';

import {RUNTIME_FILES_DIR, SANDBOX_DIR} from '#/pages.ts';
import {createSandboxPublisher} from '#/sandboxPublisher.ts';
import {CHART_FONT_FACES} from '#/theme.ts';

/*
 * Constants.
 */

const TEST_PAGE_PORT = readRuntimeTestPort(process.env);

const PACKAGE_ROOT = fileURLToPath(new URL('./', import.meta.url));

const SANDBOX_ROOT = fileURLToPath(new URL('./src/sandbox/', import.meta.url));

/** The shared runtime files origin's page, built apart so it never ships on a notebook's origin. */
const RUNTIME_FILES_ROOT = fileURLToPath(new URL('./src/runtimeFilesPage/', import.meta.url));

/** Suites that run in Node rather than a browser. */
const NODE_SUITES = [
  'src/chartInteractions.test.ts',
  'src/sandboxPublisher.test.ts',
  'src/pythonDiagnosticsBuild.test.ts',
  'src/schemas/messages.test.ts',
  'src/schemas/displays.test.ts',
  'src/schemas/chartPicks.test.ts',
  'src/lib/chartPickAdmission.test.ts',
  'src/lib/capturedGraph.test.ts',
  'src/lib/cellRecords.test.ts',
  'src/sandbox/cellModules.test.ts',
  'src/sandbox/python/pythonCells.test.ts',
  'src/sandbox/r/rCells.test.ts',
  'src/sandbox/r/rValues.test.ts',
  'src/sandbox/sql/sqlValues.test.ts',
  'src/sandbox/runScheduler.test.ts',
  'src/pages.test.ts',
  'src/sandboxConfig.test.ts',
  'src/sandboxPagesBuild.test.ts',
  'src/sandbox/display/plotlyModel.test.ts',
  'src/sandbox/display/plotlyZoom.test.ts',
  'src/sandbox/display/vegaZoom.test.ts',
  'src/sandbox/display/zoomRange.test.ts',
  'src/sandbox/display/plotlyPointIdentity.test.ts',
  'src/sandbox/chartIdentities.test.ts',
  'src/sandbox/nativeChart.test.ts',
  'src/sandbox/nativeControls.test.ts',
  'src/sandbox/r/rSvgCanvas.test.ts',
  'src/sandbox/r/rAnswers.test.ts',
  'src/runtimeFiles.test.ts',
  'src/runtimeFilesPage.test.ts',
  'src/sandbox/runtimeFileReader.test.ts',
  'src/sandbox/runtimeFilesOpener.test.ts',
  'src/sandbox/runtimeFileCache.test.ts',
  'src/sandbox/workerRuntimeFiles.test.ts'
];

/** Recording and frame conformance also run in Firefox, without widening other interpreter suites. */
const FIREFOX_SUITES = [
  'src/firstRunLoading.test.ts',
  'src/sandbox/workerLane.test.ts',
  'src/sandbox/python/pythonPackages.test.ts',
  'src/sandbox/r/rInstall.test.ts',
  'src/recordingCodec.test.ts',
  'src/frames.test.ts',
  'src/displayFrames.test.ts',
  'src/sandbox/display/chartFont.test.ts',
  'src/sandbox/lua/*.test.ts',
  'src/languageValues.test.ts',
  'src/capturedGraphRuntime.test.ts'
];

/** Each page a sandbox serves, by the name its built file takes. */
const SANDBOX_PAGES = ['runtime', 'view', 'display'] as const;

/**
 * The pages' classic scripts, which run before a frame's first paint. A bundler leaves a classic script
 * as it is, so the build copies each beside the pages.
 */
const CLASSIC_SCRIPTS = ['frameTheme.js'] as const;

const R_TABLE_BRIDGE_FILE = 'rTableBridge.js';
const R_TABLE_BRIDGE_GLOBAL = 'TyperionRTableBridge';

const DEPENDENCIES_LICENCE = 'LICENSE-dependencies.txt';

/** The font's licence, which must ship wherever the font does. */
const FONT_LICENCE = 'LICENSE-NebulaSans.txt';

/** The URLs the test page and its frames requested, from each `watchRequests` on. */
const requestLog: {urls: string[]; stop: (() => void) | undefined} = {urls: [], stop: undefined};

/*
 * Config.
 */

/**
 * The build is the sandbox pages, built once with no host in them, into `SANDBOX_DIR`. Every script of
 * theirs is a file on the sandbox origin, never inline or a `data:` URL, so a host's policy needs no
 * `'unsafe-inline'`.
 */
export default defineConfig({
  // Through the task runner's cache alone: a cache hit trusts `SANDBOX_DIR` as it stands, so a build
  // outside it could leave pages the cache takes for current.
  run: {tasks: {pages: {command: 'vp build'}}},
  root: SANDBOX_ROOT,
  publicDir: '../vendor',
  build: {
    outDir: SANDBOX_DIR,
    emptyOutDir: true,
    assetsInlineLimit: 0,
    license: {fileName: DEPENDENCIES_LICENCE},
    rollupOptions: {
      input: Object.fromEntries(SANDBOX_PAGES.map(page => [page, `${SANDBOX_ROOT}${page}.html`]))
    }
  },
  // Workers build as modules, since they import modules of their own at run time, as Pyodide's.
  worker: {format: 'es'},
  plugins: [
    copyChartFont(),
    copyClassicScripts(),
    buildRTableBridge(),
    buildRuntimeFilesPage(),
    copySqlLicense(),
    createSandboxPublisher()
  ],
  // Bundled before the first test loads, since a dependency found mid-run reloads the page under it.
  optimizeDeps: {
    include: [
      '@tanstack/hotkeys',
      'valibot',
      '@duckdb/duckdb-wasm',
      '@typerionlabs/compiler > acorn',
      '@typerionlabs/compiler > @typerionlabs/python > @lezer/python',
      '@typerionlabs/format > es-module-lexer/js'
    ]
  },
  test: {
    ...FUNCTIONAL_TESTS,
    root: PACKAGE_ROOT,
    // Live suites each hold Pyodide or webR and cannot run several files at once.
    fileParallelism: false,
    api: false,
    projects: [
      {
        extends: true,
        test: {name: 'node', include: NODE_SUITES}
      },
      {
        extends: true,
        test: {
          name: 'browser',
          include: ['src/**/*.test.ts'],
          exclude: NODE_SUITES,
          globalSetup: ['./globalSetup.ts'],
          setupFiles: ['@typerionlabs/config/testAssetSetup'],
          api: {host: '127.0.0.1', port: TEST_PAGE_PORT, strictPort: true},
          browser: {
            enabled: true,
            provider: playwright(),
            commands: {
              watchRequests,
              readRequests,
              cacheTestAssets,
              reportTestAssets
            },
            headless: true,
            screenshotFailures: false,
            instances: [
              {browser: 'chromium', name: 'chromium'},
              {browser: 'firefox', name: 'firefox', include: FIREFOX_SUITES},
              {browser: 'webkit', name: 'webkit'}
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

/** @sideEffect Starts a fresh log of every request the page and its frames make. */
function watchRequests({page}: BrowserCommandContext): void {
  requestLog.stop?.();
  requestLog.urls = [];
  const note = (request: {url: () => string}): void => {
    requestLog.urls.push(request.url());
  };
  page.on('request', note);
  requestLog.stop = () => page.off('request', note);
}

function readRequests(): readonly string[] {
  return requestLog.urls;
}

function copyChartFont(): Plugin {
  const require = createRequire(import.meta.url);
  const readFont = (file: string): Buffer => readFileSync(require.resolve(`@typerionlabs/ui/fonts/${file}`));
  const files = [
    ...CHART_FONT_FACES.map(face => face.path.slice(1)),
    ...new Set(CHART_FONT_FACES.map(face => `${posix.dirname(face.path).slice(1)}/${FONT_LICENCE}`))
  ];
  return {
    name: 'copy-chart-font',
    generateBundle() {
      for (const fileName of files) {
        this.emitFile({type: 'asset', fileName, source: readFont(basename(fileName))});
      }
    }
  };
}

function copyClassicScripts(): Plugin {
  return {
    name: 'copy-classic-scripts',
    generateBundle() {
      for (const fileName of CLASSIC_SCRIPTS) {
        this.emitFile({type: 'asset', fileName, source: readFileSync(`${SANDBOX_ROOT}${fileName}`)});
      }
    }
  };
}

function buildRTableBridge(): Plugin {
  return {
    name: 'build-r-table-bridge',
    apply: 'build',
    applyToEnvironment(environment) {
      return environment.name === 'client' && !environment.config.isWorker;
    },
    generateBundle: {
      order: 'post',
      async handler(_output, bundle) {
        const result = await build({
          configFile: false,
          root: SANDBOX_ROOT,
          publicDir: false,
          build: {
            write: false,
            watch: null,
            sourcemap: false,
            license: {fileName: DEPENDENCIES_LICENCE},
            lib: {
              entry: `${SANDBOX_ROOT}r/rTableBridge.ts`,
              name: R_TABLE_BRIDGE_GLOBAL,
              formats: ['iife'],
              fileName: () => R_TABLE_BRIDGE_FILE
            },
            rolldownOptions: {output: {codeSplitting: false}}
          }
        });
        const output = readRTableBridgeOutput(result);
        const chunk = readRTableBridgeChunk(output);
        checkRTableBridgeLinkage(chunk);
        if (bundle[R_TABLE_BRIDGE_FILE] !== undefined) {
          throw new Error('R table bridge output conflicts with another sandbox asset');
        }

        appendRTableBridgeLicence(bundle, output);
        for (const id of chunk.moduleIds) {
          if (!id.startsWith('\0')) {
            this.addWatchFile(id);
          }
        }
        this.emitFile({type: 'asset', fileName: R_TABLE_BRIDGE_FILE, source: chunk.code});
      }
    }
  };
}

function readRTableBridgeOutput(
  result: Rolldown.RolldownOutput | Rolldown.RolldownOutput[] | Rolldown.RolldownWatcher
) {
  const outputs = Array.isArray(result) ? result : [result];
  const [output] = outputs;
  if (outputs.length !== 1 || output === undefined || !('output' in output)) {
    throw new Error('R table bridge build must produce one library output');
  }
  return output.output;
}

function readRTableBridgeChunk(output: Rolldown.RolldownOutput['output']) {
  const chunks = output.filter(file => file.type === 'chunk');
  const [chunk] = chunks;
  if (output.length !== 2 || chunks.length !== 1 || chunk === undefined) {
    throw new Error('R table bridge must be one classic script and its dependency licence');
  }
  return chunk;
}

function checkRTableBridgeLinkage(chunk: Rolldown.OutputChunk): void {
  if (
    chunk.imports.length !== 0 ||
    chunk.dynamicImports.length !== 0 ||
    chunk.exports.length !== 1 ||
    chunk.exports[0] !== 'dispatch'
  ) {
    throw new Error('R table bridge must be self-contained and export dispatch');
  }
}

/** @sideEffect Publishes notices for the library's separately built dependency closure. */
function appendRTableBridgeLicence(
  bundle: Rolldown.OutputBundle,
  output: Rolldown.RolldownOutput['output']
): void {
  const main = readLicenceAsset(bundle[DEPENDENCIES_LICENCE]);
  const bridge = readLicenceAsset(output.find(file => file.fileName === DEPENDENCIES_LICENCE));
  main.source = [main.source, bridge.source]
    .map(source => (typeof source === 'string' ? source : Buffer.from(source).toString('utf8')))
    .join('\n');
}

function readLicenceAsset(
  file: Rolldown.OutputAsset | Rolldown.OutputChunk | undefined
): Rolldown.OutputAsset {
  if (file === undefined || file.type !== 'asset') {
    throw new Error('R table bridge requires the generated dependency licence');
  }
  return file;
}

/** Writes the runtime files page into `RUNTIME_FILES_DIR`, beside the sandbox pages but never among them. */
function buildRuntimeFilesPage(): Plugin {
  return {
    name: 'build-runtime-files-page',
    apply: 'build',
    applyToEnvironment(environment) {
      return environment.name === 'client' && !environment.config.isWorker;
    },
    async closeBundle() {
      await build({
        configFile: false,
        root: RUNTIME_FILES_ROOT,
        publicDir: false,
        logLevel: 'warn',
        build: {
          outDir: RUNTIME_FILES_DIR,
          emptyOutDir: true,
          assetsInlineLimit: 0,
          license: {fileName: DEPENDENCIES_LICENCE},
          rollupOptions: {input: {'runtime-files': `${RUNTIME_FILES_ROOT}runtime-files.html`}}
        }
      });
    }
  };
}

function copySqlLicense(): Plugin {
  const require = createRequire(import.meta.url);
  const duckdbRequire = createRequire(require.resolve('@duckdb/duckdb-wasm'));
  const arrowNotice = `${dirname(duckdbRequire.resolve('apache-arrow'))}/NOTICE.txt`;
  return {
    name: 'copy-sql-license',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'LICENSE-DuckDB.txt',
        source: readFileSync(`${SANDBOX_ROOT}sql/LICENSE-DuckDB.txt`)
      });
      this.emitFile({type: 'asset', fileName: 'NOTICE-Arrow.txt', source: readFileSync(arrowNotice)});
    }
  };
}
