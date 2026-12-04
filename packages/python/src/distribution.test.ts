import {describe, expect, test, vi} from 'vitest';

import {PYODIDE_CORE_FILES, PYODIDE_URL, readPyodideDistribution, readPyodideFile} from '#/distribution.ts';
import {PythonPackageError} from '#/packageErrors.ts';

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

test("takes a checked reader's bytes for each artifact, asking it by URL and pin, and fetches nothing", async () => {
  const fetchFile = vi.fn<typeof fetch>();
  const readCheckedFile = vi.fn(async () => UNPINNED_WASM.slice().buffer);
  const bytes = await readPyodideFile('wasm', fetchFile, readCheckedFile);
  expect(new Uint8Array(bytes)).toEqual(UNPINNED_WASM);
  expect(readCheckedFile).toHaveBeenCalledWith({
    url: `${PYODIDE_URL}${PYODIDE_CORE_FILES.wasm.name}`,
    sha256: PYODIDE_CORE_FILES.wasm.sha256
  });
  expect(fetchFile).not.toHaveBeenCalled();
});

test('canonicalizes SDK distribution names without changing case-sensitive import names', async () => {
  const bytes = new TextEncoder().encode(
    JSON.stringify({
      packages: {
        pillow: {
          name: 'Pillow',
          version: '12.2.0',
          sha256: 'a'.repeat(64),
          file_name: 'pillow.whl',
          imports: ['PIL'],
          depends: []
        }
      }
    })
  ).buffer;
  const distribution = await readPyodideDistribution(vi.fn<typeof fetch>(), async () => bytes);

  expect(distribution.packages.get('pillow')).toMatchObject({name: 'pillow', imports: ['PIL']});
  expect(distribution.modules.has('PIL')).toBe(true);
});

test.each([
  async () => {
    throw new TypeError('The socket connection was closed unexpectedly.');
  },
  async () => new Response('', {status: 503}),
  async () =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.error(new TypeError('The download stopped.'));
        }
      })
    )
])('a failed catalog download stays a network failure and can be tried again', async fetchFile => {
  const read = vi.fn<typeof fetch>(fetchFile);
  await expect(readPyodideDistribution(read)).rejects.toMatchObject({
    code: 'network',
    name: 'PythonPackageError'
  });
  await expect(readPyodideDistribution(read)).rejects.toBeInstanceOf(PythonPackageError);
  expect(read).toHaveBeenCalledTimes(2);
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
