import {describe, expect, test} from 'vitest';

import {PYODIDE_CORE_FILES, readPyodideDistribution, readPyodideFile} from '#/distribution.ts';

/*
 * Constants.
 */

/** Keeps ordinary unit verification offline. The live sweep explicitly checks upstream pins. */
const IS_CDN_CHECKED = process.env.TYPERION_CHECK_CDN === '1';
const CDN_TIMEOUT_MS = 120_000;
/** Valid Wasm whose format cannot stand in for the interpreter's digest. */
const UNPINNED_WASM = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);

/*
 * Tests.
 */

test('rejects valid Wasm bytes that do not match the interpreter pin', async () => {
  const fetchFile: typeof fetch = async () => new Response(UNPINNED_WASM);
  await expect(readPyodideFile('wasm', fetchFile)).rejects.toThrow(Error);
});

describe.runIf(IS_CDN_CHECKED)('the pinned CDN, live', () => {
  test(
    'still serves each core file and the catalog at its pin',
    async () => {
      for (const name of Object.keys(PYODIDE_CORE_FILES) as (keyof typeof PYODIDE_CORE_FILES)[]) {
        await expect(readPyodideFile(name, fetch)).resolves.toBeInstanceOf(ArrayBuffer);
      }
      await expect(readPyodideDistribution(fetch)).resolves.toMatchObject({packages: expect.any(Map)});
    },
    CDN_TIMEOUT_MS
  );
});
