import {readFile} from 'node:fs/promises';

import {describe, expect, it} from 'vite-plus/test';

import {loadTsrsChecker} from '#/tsrsChecker.ts';

/*
 * Constants.
 */

const TSRS_WASM_URL = new URL('./vendor/tsrs/tsrs.wasm', import.meta.url);

const ROOT = '/program';

const TSCONFIG = JSON.stringify({
  compilerOptions: {strict: true, lib: ['es2023'], types: []},
  include: ['*.ts']
});

const CELL_PATH = `${ROOT}/cell.ts`;

const CELL_SOURCE = 'const total = 2; total.toFixed(1);';

/*
 * Tests.
 */

describe('loadTsrsChecker', () => {
  it('names the status of a WebAssembly the server failed to serve', async () => {
    const response = new Response('Not found', {status: 404});

    await expect(loadTsrsChecker(response)).rejects.toThrow(
      /^Couldn't load the TypeScript checker: .* answered 404\.$/
    );
  });

  it("refuses a rename of the language's own name, and keeps the session", async () => {
    const checker = await loadTsrsChecker(await readFile(TSRS_WASM_URL));
    const session = checker.startSession(ROOT, {[`${ROOT}/tsconfig.json`]: TSCONFIG});
    session.open(CELL_PATH, CELL_SOURCE);
    const at = (text: string) => ({line: 0, character: CELL_SOURCE.indexOf(text) + 1});

    const rename = session.rename(CELL_PATH, at('toFixed'), 'fixed');
    const hover = session.hover(CELL_PATH, at('total'));
    session.dispose();

    expect(rename).toEqual({kind: 'refused', reason: "There's nothing here this notebook can rename."});
    expect(hover?.contents.value).toContain('const total: 2');
  });

  it('compiles a response a server sends without the WebAssembly type, as a plain file server does', async () => {
    const response = new Response(await readFile(TSRS_WASM_URL), {
      headers: {'content-type': 'application/octet-stream'}
    });

    const checker = await loadTsrsChecker(response);

    expect(checker.startSession).toBeTypeOf('function');
  });
});
