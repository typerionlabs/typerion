import {WEBR_HASHES, WEBR_URL} from '@typerionlabs/runtime/runtime-assets';

import {expect, test} from './test.fixture.ts';

/*
 * Constants.
 */

const WASM_FILE = {url: `${WEBR_URL}R.wasm`, sha256: WEBR_HASHES['R.wasm']};

/*
 * Tests.
 */

test('a cached dependency stream keeps every pinned byte', async ({page}) => {
  await page.goto('/');
  const hash = await page.evaluate(async url => {
    await (await fetch(url)).arrayBuffer();
    const response = await fetch(url);
    const reader = response.body!.getReader();
    const parts: Uint8Array<ArrayBuffer>[] = [];
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      parts.push(new Uint8Array(part.value));
    }
    const bytes = await new Blob(parts).arrayBuffer();
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return btoa(String.fromCharCode(...digest));
  }, WASM_FILE.url);
  expect(hash).toBe(WASM_FILE.sha256);
});
