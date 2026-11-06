import {describe, expect, test} from 'vite-plus/test';

import {checkIsLoadFailure} from '#/sandbox/display/loadFailure.ts';
import {checkScriptHash} from '#/sandbox/display/pinnedScripts.ts';

/*
 * Constants.
 */

const SCRIPT = {url: 'https://cdn.example/lib.js', sha256: 'n4bQgYhMfWWaL+qgxVrQFaO/TxsrC4Is0V1sFbDwCgg='};

/*
 * Tests.
 */

describe('checkScriptHash', () => {
  test('passes the bytes pinned', async () => {
    await expect(checkScriptHash(encode('test'), SCRIPT)).resolves.toBeUndefined();
  });

  test('refuses other bytes as a load failure, naming the file', async () => {
    const refusal = await checkScriptHash(encode('test;'), SCRIPT).catch((error: unknown) => error);

    expect(checkIsLoadFailure(refusal)).toBe(true);
    expect(String(refusal)).toContain("https://cdn.example/lib.js isn't the file Typerion pinned");
  });
});

/*
 * Helpers.
 */

function encode(text: string): ArrayBuffer {
  return new TextEncoder().encode(text).buffer as ArrayBuffer;
}
