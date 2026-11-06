import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

import {defineConfig} from 'vite-plus';
import type {Plugin} from 'vite-plus';

import {computeThirdPartyNotices} from './thirdPartyNotices.ts';

/*
 * Constants.
 */

/**
 * tsrs's WebAssembly and its licence, which the compiler's Node entry reads beside itself. Bundled into
 * `cli.js`, that entry reads them beside the bundle, at the same relative path.
 */
const TSRS_DIR = 'vendor/tsrs/';

const TSRS_FILES = ['tsrs.wasm', 'LICENSE', 'NOTICE'];

const NOTICES_FILE = 'THIRD_PARTY_NOTICES.md';

/*
 * Config.
 */

/**
 * The CLI ships as one `dist/cli.js` that Node runs as it is, with every workspace and npm dependency
 * inside it, so the published package has none.
 */
export default defineConfig({
  build: {
    ssr: 'src/cli.ts',
    outDir: 'dist',
    emptyOutDir: true,
    target: 'node22',
    rollupOptions: {output: {entryFileNames: 'cli.js'}}
  },
  ssr: {noExternal: true},
  plugins: [copyTsrs(), writeThirdPartyNotices()],
  test: {
    include: ['src/**/*.test.ts', '*.test.ts'],
    environment: 'node',
    globalSetup: ['./globalSetup.ts'],
    // Loading tsrs and checking a notebook can take several seconds on a cold machine.
    testTimeout: 30_000
  }
});

/*
 * Helpers.
 */

function copyTsrs(): Plugin {
  return {
    name: 'copy-tsrs',
    generateBundle() {
      const require = createRequire(import.meta.url);
      const compilerEntry = pathToFileURL(require.resolve('@typerionlabs/compiler/node'));
      for (const file of TSRS_FILES) {
        const fileName = `${TSRS_DIR}${file}`;
        this.emitFile({type: 'asset', fileName, source: readFileSync(new URL(fileName, compilerEntry))});
      }
    }
  };
}

/** Credits each npm package the bundle took in with its licence text. */
function writeThirdPartyNotices(): Plugin {
  return {
    name: 'write-third-party-notices',
    generateBundle(_options, bundle) {
      const moduleIds = Object.values(bundle).flatMap(output =>
        output.type === 'chunk' ? output.moduleIds : []
      );
      this.emitFile({type: 'asset', fileName: NOTICES_FILE, source: computeThirdPartyNotices(moduleIds)});
    }
  };
}
