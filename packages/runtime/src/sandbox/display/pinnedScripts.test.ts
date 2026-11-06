import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {checkIsLoadFailure} from '#/sandbox/display/loadFailure.ts';
import {loadPinnedScripts} from '#/sandbox/display/pinnedScripts.ts';

/*
 * Constants.
 */

const SCRIPT = {url: 'https://cdn.example/lib.js', sha256: 'n4bQgYhMfWWaL+qgxVrQFaO/TxsrC4Is0V1sFbDwCgg='};

/*
 * Tests.
 */

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loadPinnedScripts', () => {
  test('refuses other bytes as a load failure, naming the file, and runs nothing', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('globalThis.ran = true;')));

    const refusal = await loadPinnedScripts([SCRIPT]).catch((error: unknown) => error);

    expect(checkIsLoadFailure(refusal)).toBe(true);
    expect(String(refusal)).toContain("https://cdn.example/lib.js isn't the file Typerion pinned");
    expect('ran' in globalThis).toBe(false);
  });
});
