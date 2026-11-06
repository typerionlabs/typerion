import {readFile} from 'node:fs/promises';

import {createCompileTools} from '#/compileTools.ts';
import type {CompileTools} from '#/compileTools.ts';
import {loadTsrsChecker} from '#/tsrsChecker.ts';

/*
 * Constants.
 */

const TSRS_WASM_URL = new URL('./vendor/tsrs/tsrs.wasm', import.meta.url);

/**
 * Loads the compilers from this package's own files. Nothing loads on import, so a caller that never
 * builds a notebook never reads the WebAssembly.
 * @sideEffect Reads and compiles tsrs's WebAssembly from disk.
 */
export async function loadCompileTools(): Promise<CompileTools> {
  return createCompileTools(await loadTsrsChecker(await readFile(TSRS_WASM_URL)));
}
