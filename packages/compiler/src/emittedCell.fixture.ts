import {readFile} from 'node:fs/promises';

import {expect} from 'vite-plus/test';

import {computeBaseFiles, PROGRAM_ROOT} from '#/notebookProgram.ts';
import {loadTsrsChecker} from '#/tsrsChecker.ts';

/*
 * Constants.
 */

const TSRS_WASM_URL = new URL('./vendor/tsrs/tsrs.wasm', import.meta.url);

const VIEW_STUB_URL = `data:text/javascript,${encodeURIComponent('export function table() {}')}`;

const BASE_FILES = computeBaseFiles({
  packages: new Map(),
  declarationFiles: new Map(),
  revision: ''
}).files;

/** @sideEffect Checks and executes generated cell code with its renderer isolated from row values. */
export async function executeEmittedCell<T>(cellName: string, typescript: string): Promise<T> {
  const checker = await loadTsrsChecker(await readFile(TSRS_WASM_URL));
  const session = checker.startSession(PROGRAM_ROOT, BASE_FILES);
  try {
    const path = `${PROGRAM_ROOT}/cells/${cellName}.ts`;
    session.open(path, typescript);
    const result = await session.check([path]);
    expect(result.diagnostics).toEqual([]);
    const javascript = result.emitted.get(`${PROGRAM_ROOT}/out/cells/${cellName}.js`);
    if (javascript === undefined) {
      throw new Error(`Expected emitted JavaScript for ${cellName}.`);
    }
    const source = javascript.replace("'typerion:view'", JSON.stringify(VIEW_STUB_URL));
    const url = `data:text/javascript,${encodeURIComponent(source)}`;
    // Each case generates its own module, so a static import cannot name it.
    return (await import(/* @vite-ignore */ url)) as T;
  } finally {
    session.dispose();
  }
}
