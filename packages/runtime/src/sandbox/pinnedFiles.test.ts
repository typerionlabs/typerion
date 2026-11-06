import {describe, expect, test} from 'vite-plus/test';

import {checkPinnedHash} from '#/sandbox/pinnedFiles.ts';

/*
 * Constants.
 */

const FILE = {url: 'https://cdn.example/lib.js', sha256: 'n4bQgYhMfWWaL+qgxVrQFaO/TxsrC4Is0V1sFbDwCgg='};

/*
 * Tests.
 */

describe('checkPinnedHash', () => {
  test('passes the bytes pinned', async () => {
    await expect(checkPinnedHash(encode('test'), FILE)).resolves.toBeUndefined();
  });

  test('refuses other bytes, naming the file', async () => {
    await expect(checkPinnedHash(encode('test;'), FILE)).rejects.toThrow(
      "https://cdn.example/lib.js isn't the file Typerion pinned"
    );
  });
});

/*
 * Helpers.
 */

function encode(text: string): ArrayBuffer {
  return new TextEncoder().encode(text).buffer as ArrayBuffer;
}
