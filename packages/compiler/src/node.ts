import {readFile} from 'node:fs/promises';

import type {PinnedFileStore} from '@typerionlabs/lua';

import {createCompileTools} from '#/compileTools.ts';
import type {CompileTools} from '#/compileTools.ts';
import {createScientificPythonTypes, SCIENTIFIC_TYPES_URL} from '#/scientificPythonTypes.ts';
import {loadTsrsChecker} from '#/tsrsChecker.ts';

/*
 * Types.
 */

export type LoadOptions = {
  /** How npm packages' declarations are fetched from esm.sh. Node's own `fetch` by default. */
  readonly fetch?: typeof fetch;
  /** Adds pinned pandas and NumPy declarations without changing browser defaults. */
  readonly pythonPackageTypes?: 'scientific';
  /** Keeps the LuaRocks archives a lock pins, verified on every read. None by default. */
  readonly pinnedFiles?: PinnedFileStore;
};

/*
 * Constants.
 */

const TSRS_WASM_URL = new URL('./vendor/tsrs/tsrs.wasm', import.meta.url);

/**
 * Loads the compilers from this package's own files. Nothing loads on import, so a caller that never
 * builds a notebook never reads the WebAssembly.
 * @sideEffect Reads and compiles tsrs's WebAssembly from disk.
 */
export async function loadCompileTools(options: LoadOptions = {}): Promise<CompileTools> {
  const checker = await loadTsrsChecker(await readFile(TSRS_WASM_URL));
  return createCompileTools(
    checker,
    options.fetch ?? fetch,
    async () => {
      // A static import would also load Python's analyzer chunk for notebooks in other languages.
      const {loadPythonChecker} = await import('#/pythonChecker/pythonChecker.ts');
      return loadPythonChecker(await readFile(new URL('./vendor/ty/ty.wasm', import.meta.url)));
    },
    undefined,
    undefined,
    options.pythonPackageTypes === 'scientific'
      ? createScientificPythonTypes(
          options.fetch ?? fetch,
          async () => new Uint8Array(await readFile(SCIENTIFIC_TYPES_URL))
        )
      : undefined,
    async () => {
      const {loadLuaAnalyzer} = await import('#/luaChecker/luaChecker.ts');
      return loadLuaAnalyzer(await readFile(new URL('./vendor/emmylua/checker_bg.wasm', import.meta.url)));
    },
    options.pinnedFiles
  );
}
