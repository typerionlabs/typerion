import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {loadWebR} from '#/sandbox/r/webR.ts';

/*
 * Constants.
 */

const CDN = 'https://webr.r-wasm.org/v0.6.0/';

const CORE_FILES = ['webr.mjs', 'webr-worker.js', 'R.js', 'R.wasm', 'libRblas.so', 'libRlapack.so'];

/*
 * Tests.
 */

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loadWebR', () => {
  test("refuses a CDN's file that isn't the one pinned, before any of webR runs", async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      asked.push(url);
      return Promise.resolve(new Response('globalThis.ranWebR = true;'));
    });

    await expect(loadWebR(() => undefined)).rejects.toThrow("isn't the file Typerion pinned");
    expect(asked).toEqual(CORE_FILES.map(file => `${CDN}${file}`));
    expect('ranWebR' in globalThis).toBe(false);
  });
});
