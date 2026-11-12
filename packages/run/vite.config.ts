import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join, relative} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

import {copyNativeCompilers} from '@typerionlabs/compiler/native-files';
import {build, defineConfig} from 'vite-plus';
import type {Plugin} from 'vite-plus';

/*
 * Constants.
 */

const PACKAGE_DIR = fileURLToPath(new URL('./', import.meta.url));

const require = createRequire(import.meta.url);

/**
 * Where the runtime's build writes its sandbox pages, as its `pages` module names it. The config reads
 * the path rather than importing that module, whose `#/` imports Node can't load as source.
 */
const SANDBOX_DIR = fileURLToPath(
  new URL('../dist/sandbox/', pathToFileURL(require.resolve('@typerionlabs/runtime/pages')))
);

/** The runtime's build, which writes the sandbox pages this package stages, run first and cached. */
const PAGES_BUILD = '@typerionlabs/runtime#build';

/** Drives a browser through its own driver process, so it stays a dependency rather than bundled. */
const BROWSER_DRIVER = 'playwright-core';

const HOST_PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Typerion run</title>
    <script type="module" src="host.js"></script>
  </head>
  <body></body>
</html>
`;

/*
 * Config.
 */

/**
 * The CLI bundles its workspace dependencies. Beside it sit the compilers, the host page bundled for the
 * browser, and the runtime's sandbox pages as the runtime builds them.
 */
export default defineConfig({
  build: {
    ssr: 'src/cli.ts',
    outDir: 'dist',
    emptyOutDir: true,
    target: 'node22',
    rollupOptions: {external: [BROWSER_DRIVER], output: {entryFileNames: 'cli.js'}}
  },
  ssr: {noExternal: true, external: [BROWSER_DRIVER]},
  plugins: [copyNativeCompilers(), copySandboxPages(), buildHostPage()],
  run: {
    tasks: {
      bundle: {command: 'vp build', dependsOn: [PAGES_BUILD]},
      suites: {command: 'vp test', dependsOn: [PAGES_BUILD]}
    }
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['./globalSetup.ts'],
    // Loading tsrs and building a notebook can take several seconds on a cold machine.
    testTimeout: 30_000
  }
});

/*
 * Helpers.
 */

/** Stages the runtime's built sandbox pages, which the bundle task builds first. */
function copySandboxPages(): Plugin {
  return {
    name: 'copy-sandbox-pages',
    generateBundle() {
      if (!existsSync(SANDBOX_DIR)) {
        throw new Error(
          `The sandbox pages aren't built at ${SANDBOX_DIR}. Run \`bun run --filter @typerionlabs/runtime build\`.`
        );
      }
      for (const path of listFiles(SANDBOX_DIR)) {
        const fileName = join('sandbox', relative(SANDBOX_DIR, path));
        this.emitFile({type: 'asset', fileName, source: readFileSync(path)});
      }
    }
  };
}

/** Bundles the host page for the browser into one script, which its server serves as `host.js`. */
function buildHostPage(): Plugin {
  return {
    name: 'build-host-page',
    async closeBundle() {
      await build({
        configFile: false,
        root: PACKAGE_DIR,
        logLevel: 'warn',
        build: {
          outDir: 'dist/host',
          emptyOutDir: true,
          rollupOptions: {
            input: 'src/host/host.ts',
            output: {entryFileNames: 'host.js', codeSplitting: false}
          }
        },
        plugins: [
          {
            name: 'write-host-page',
            generateBundle() {
              this.emitFile({type: 'asset', fileName: 'host.html', source: HOST_PAGE});
            }
          }
        ]
      });
    }
  };
}

function listFiles(dir: string): readonly string[] {
  return readdirSync(dir, {withFileTypes: true, recursive: true}).flatMap(entry =>
    entry.isFile() ? [join(entry.parentPath, entry.name)] : []
  );
}
