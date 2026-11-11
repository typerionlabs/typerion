import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {basename, dirname, posix} from 'node:path';
import {fileURLToPath} from 'node:url';

import {readRuntimeTestPort} from '@typerionlabs/config/testPorts';
import {defineConfig} from 'vite-plus';
import type {Plugin} from 'vite-plus';
import {playwright} from 'vite-plus/test/browser-playwright';

import {SANDBOX_DIR} from '#/pages.ts';
import {createSandboxPublisher} from '#/sandboxPublisher.ts';
import {CHART_FONT_FACES} from '#/theme.ts';

/*
 * Constants.
 */

const TEST_PAGE_PORT = readRuntimeTestPort(process.env);

const PACKAGE_ROOT = fileURLToPath(new URL('./', import.meta.url));

const SANDBOX_ROOT = fileURLToPath(new URL('./src/sandbox/', import.meta.url));

/** Suites that read the disk or serve HTTP, which run in Node rather than a browser. */
const NODE_SUITES = ['src/sandboxPublisher.test.ts', 'src/pages.test.ts'];

/** Each page a sandbox serves, by the name its built file takes. */
const SANDBOX_PAGES = ['runtime', 'view', 'display'] as const;

/**
 * The pages' classic scripts, which run before a frame's first paint. A bundler leaves a classic script
 * as it is, so the build copies each beside the pages.
 */
const CLASSIC_SCRIPTS = ['frameTheme.js'] as const;

/** The font's licence, which must ship wherever the font does. */
const FONT_LICENCE = 'LICENSE-NebulaSans.txt';

/*
 * Config.
 */

/**
 * The build is the sandbox pages, built once with no host in them, into `SANDBOX_DIR`. Every script of
 * theirs is a file on the sandbox origin, never inline or a `data:` URL, so a host's policy needs no
 * `'unsafe-inline'`.
 */
export default defineConfig({
  root: SANDBOX_ROOT,
  publicDir: false,
  build: {
    outDir: SANDBOX_DIR,
    emptyOutDir: true,
    assetsInlineLimit: 0,
    license: {fileName: 'LICENSE-dependencies.txt'},
    rollupOptions: {
      input: Object.fromEntries(SANDBOX_PAGES.map(page => [page, `${SANDBOX_ROOT}${page}.html`]))
    }
  },
  // Workers build as modules, since they import modules of their own at run time, as Pyodide's.
  worker: {format: 'es'},
  plugins: [copyChartFont(), copyClassicScripts(), copySqlLicense(), createSandboxPublisher()],
  // Bundled before the first test loads, since a dependency found mid-run reloads the page under it.
  optimizeDeps: {
    include: [
      '@tanstack/hotkeys',
      'valibot',
      '@duckdb/duckdb-wasm',
      '@typerionlabs/format > es-module-lexer/js'
    ]
  },
  test: {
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
          api: {host: '127.0.0.1', port: TEST_PAGE_PORT, strictPort: true},
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            screenshotFailures: false,
            instances: [
              {browser: 'chromium', name: 'chromium'},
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
