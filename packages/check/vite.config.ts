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
 * Native checkers read their Wasm beside the bundled Node entry. Their licenses and source pins
 * travel with those binaries.
 */
const NATIVE_FILES = [
  'vendor/tsrs/tsrs.wasm',
  'vendor/tsrs/LICENSE',
  'vendor/tsrs/NOTICE',
  'vendor/ty/ty.wasm',
  'vendor/ty/LICENSE',
  'vendor/ty/COMMIT',
  'vendor/ty/SOURCE'
];

const NOTICES_FILE = 'THIRD_PARTY_NOTICES.md';

/*
 * Config.
 */

/**
 * The CLI bundles its workspace and npm dependencies, so the published package has no runtime
 * package dependencies. Python's checker loads only when a notebook needs it.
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
  plugins: [copyNativeCompilers(), writeThirdPartyNotices()],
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

function copyNativeCompilers(): Plugin {
  return {
    name: 'copy-native-compilers',
    generateBundle() {
      const require = createRequire(import.meta.url);
      const compilerEntry = pathToFileURL(require.resolve('@typerionlabs/compiler/node'));
      for (const fileName of NATIVE_FILES) {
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
