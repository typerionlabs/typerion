import {PYODIDE_CORE_FILES, PYODIDE_URL, PYODIDE_VERSION} from '@typerionlabs/python/distribution';
import {describe, expect, test} from 'vite-plus/test';

import {OTHER_BYTES, PINNED_BYTES, TEST_FILE, copyBytes} from '#/runtimeFiles.fixture.ts';
import {checkHasPinnedHash, findRuntimeFile, RUNTIME_FILES} from '#/runtimeFiles.ts';
import {WEBR_HASHES, WEBR_URL, WEBR_VERSION} from '#/sandbox/r/webRCoreFiles.ts';

/*
 * Tests.
 */

describe('RUNTIME_FILES', () => {
  test("lists each runtime's data files and none of its scripts", () => {
    expect(RUNTIME_FILES.map(file => file.key)).toEqual([
      'pyodide/pyodide.asm.wasm',
      'pyodide/python_stdlib.zip',
      'pyodide/pyodide-lock.json',
      'webr/R.wasm',
      'webr/libRblas.so',
      'webr/libRlapack.so'
    ]);
  });

  test('reads each file where its runtime loads it from, with its pin, and serves it under its release', () => {
    expect(findRuntimeFile('pyodide/pyodide.asm.wasm')).toEqual({
      url: `${PYODIDE_URL}pyodide.asm.wasm`,
      sha256: PYODIDE_CORE_FILES.wasm.sha256,
      key: 'pyodide/pyodide.asm.wasm',
      servedPath: `/pyodide/${PYODIDE_VERSION}/pyodide.asm.wasm`
    });
    expect(findRuntimeFile('webr/R.wasm')).toEqual({
      url: `${WEBR_URL}R.wasm`,
      sha256: WEBR_HASHES['R.wasm'],
      key: 'webr/R.wasm',
      servedPath: `/webr/${WEBR_VERSION}/R.wasm`
    });
  });

  test('finds no file for a key no release lists', () => {
    expect(findRuntimeFile('webr/webr.mjs')).toBeUndefined();
    expect(findRuntimeFile('webr/../R.wasm')).toBeUndefined();
  });
});

describe('checkHasPinnedHash', () => {
  test('passes only the bytes pinned', async () => {
    expect(await checkHasPinnedHash(copyBytes(PINNED_BYTES), TEST_FILE)).toBe(true);
    expect(await checkHasPinnedHash(copyBytes(OTHER_BYTES), TEST_FILE)).toBe(false);
  });
});
