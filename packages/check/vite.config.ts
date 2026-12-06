import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {dirname} from 'node:path';

import {copyNativeCompilers} from '@typerionlabs/compiler/native-files';
import {build, defineConfig} from 'vite-plus';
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
 * The published CLI has no runtime package dependencies. Native engines load from its own files.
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

/** @sideEffect Bundles SQL's native files and credits every included dependency. */
function writeThirdPartyNotices(): Plugin {
  return {
    name: 'write-third-party-notices',
    async generateBundle(_options, bundle) {
      const require = createRequire(import.meta.url);
      const client = require.resolve('@duckdb/duckdb-wasm/blocking');
      const arrow = await buildSqlArrow(client);
      for (const output of arrow.output) {
        this.emitFile({
          type: 'asset',
          fileName: output.fileName,
          source: output.type === 'chunk' ? output.code : output.source
        });
      }
      const source = readSqlClient(client);
      this.emitFile({
        type: 'asset',
        fileName: 'vendor/sql/duckdb-node-blocking.cjs',
        source
      });
      const engine = readSqlEngine(require.resolve('@duckdb/duckdb-wasm/dist/duckdb-eh.wasm'));
      this.emitFile({
        type: 'asset',
        fileName: 'vendor/sql/duckdb-eh.wasm',
        source: engine
      });
      this.emitFile({
        type: 'asset',
        fileName: 'vendor/sql/duckdb-eh.wasm.sha256',
        source: `${createHash('sha256').update(engine).digest('hex')}\n`
      });
      const moduleIds = [
        client,
        ...Object.values(bundle).flatMap(output => (output.type === 'chunk' ? output.moduleIds : [])),
        ...arrow.output.flatMap(output => (output.type === 'chunk' ? output.moduleIds : []))
      ];
      const sqlLicense = readFileSync(
        new URL('../runtime/src/sandbox/sql/LICENSE-DuckDB.txt', import.meta.url),
        'utf8'
      );
      this.emitFile({
        type: 'asset',
        fileName: NOTICES_FILE,
        source: computeThirdPartyNotices(moduleIds, {'@duckdb/duckdb-wasm@1.32.0': sqlLicense})
      });
    }
  };
}

/** @sideEffect Builds the native loader's Arrow dependency as a self-contained CommonJS module. */
async function buildSqlArrow(client: string) {
  const require = createRequire(import.meta.url);
  const arrow = await build({
    configFile: false,
    publicDir: false,
    ssr: {noExternal: true},
    build: {
      ssr: require.resolve('apache-arrow', {paths: [dirname(client)]}),
      write: false,
      target: 'node22',
      rollupOptions: {
        output: {
          format: 'cjs',
          entryFileNames: 'vendor/sql/apache-arrow.cjs',
          codeSplitting: false
        }
      }
    }
  });
  if (Array.isArray(arrow) || !('output' in arrow)) {
    throw new Error('The SQL Arrow bundle did not produce files.');
  }
  return arrow;
}

/**
 * Emscripten's direct eval depends on the original CommonJS loader's lexical scope.
 * @sideEffect Reads the loader, using a private virtual directory under `/tmp`.
 */
function readSqlClient(client: string): string {
  const source = readFileSync(client, 'utf8');
  const arrowImport = 'require("apache-arrow")';
  if (!source.includes(arrowImport)) {
    throw new Error('The pinned DuckDB loader no longer names its Arrow dependency.');
  }
  return source
    .replaceAll(arrowImport, 'require("./apache-arrow.cjs")')
    .replaceAll('/home/web_user', '/tmp/sql');
}

/**
 * Upstream assertion paths are metadata. Equal-length replacement preserves Wasm data offsets.
 * @sideEffect Reads the engine's Wasm file.
 */
function readSqlEngine(path: string): Buffer {
  const bytes = readFileSync(path);
  const prefix = Buffer.from('/home/runner/work/duckdb-wasm/duckdb-wasm/');
  const replacement = Buffer.from('/vendor/duckdb/'.padEnd(prefix.length, '/'));
  for (
    let offset = bytes.indexOf(prefix);
    offset !== -1;
    offset = bytes.indexOf(prefix, offset + prefix.length)
  ) {
    bytes.set(replacement, offset);
  }
  return bytes;
}
