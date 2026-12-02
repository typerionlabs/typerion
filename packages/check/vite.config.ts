import {copyNativeCompilers} from '@typerionlabs/compiler/native-files';
import {defineConfig} from 'vite-plus';
import type {Plugin} from 'vite-plus';

import {computeThirdPartyNotices} from './thirdPartyNotices.ts';

/*
 * Constants.
 */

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
  plugins: [copyNativeCompilers({pythonPackageTypes: 'scientific'}), writeThirdPartyNotices()],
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
