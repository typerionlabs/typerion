import {readFile} from 'node:fs/promises';

import {describe, expect, it} from 'vite-plus/test';

import {loadTsrsChecker} from '#/tsrsChecker.ts';

/*
 * Constants.
 */

const TSRS_WASM_URL = new URL('./vendor/tsrs/tsrs.wasm', import.meta.url);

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

  it('compiles a response a server sends without the WebAssembly type, as a plain file server does', async () => {
    const response = new Response(await readFile(TSRS_WASM_URL), {
      headers: {'content-type': 'application/octet-stream'}
    });

    const checker = await loadTsrsChecker(response);

    expect(checker.startSession).toBeTypeOf('function');
  });
});
