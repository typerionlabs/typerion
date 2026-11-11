import {describe, expect, it} from 'vite-plus/test';

import {copyNativeCompilers} from '#/nativeFiles.ts';

/*
 * Constants.
 */

/** The first bytes of every WebAssembly module. */
const WASM_MAGIC = '0061736d';

/*
 * Tests.
 */

describe('copyNativeCompilers', () => {
  it('writes both checkers as WebAssembly, each with its license', () => {
    const files = new Map<string, Buffer>();
    copyNativeCompilers().generateBundle.call({
      emitFile: file => {
        files.set(file.fileName, file.source);
        return file.fileName;
      }
    });
    for (const checker of ['tsrs', 'ty']) {
      expect(files.get(`vendor/${checker}/${checker}.wasm`)?.subarray(0, 4).toString('hex')).toBe(WASM_MAGIC);
      expect(files.get(`vendor/${checker}/LICENSE`)?.length).toBeGreaterThan(0);
    }
  });
});
