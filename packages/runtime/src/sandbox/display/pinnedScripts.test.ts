import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {checkIsLoadFailure} from '#/sandbox/display/loadFailure.ts';
import {loadPinnedScripts} from '#/sandbox/display/pinnedScripts.ts';
import {STALL_MS} from '#/sandbox/moduleLoad.ts';

/*
 * Constants.
 */

const SCRIPT = {
  url: 'https://cdn.jsdelivr.net/npm/vega@6.2.0/build/vega.min.js',
  sha256: 'n4bQgYhMfWWaL+qgxVrQFaO/TxsrC4Is0V1sFbDwCgg='
};

/*
 * Tests.
 */

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('loadPinnedScripts', () => {
  test('refuses other bytes as a load failure, naming the file, and runs nothing', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('globalThis.ran = true;')));

    const refusal = await loadPinnedScripts([SCRIPT]).catch((error: unknown) => error);

    expect(checkIsLoadFailure(refusal)).toBe(true);
    expect(refusal).toMatchObject({
      cause: 'package-load',
      package: {ecosystem: 'npm', name: 'vega'}
    });
    expect('ran' in globalThis).toBe(false);
  });

  test('fails a library whose file stops arriving as a load failure, so the page offers Retry', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) =>
      Promise.resolve(new Response(holdBody(init.signal!)))
    );

    const loading = loadPinnedScripts([SCRIPT]).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(STALL_MS);

    const failure = await loading;
    expect(checkIsLoadFailure(failure)).toBe(true);
    expect(failure).toMatchObject({cause: 'package-load', package: {ecosystem: 'npm', name: 'vega'}});
  });
});

/*
 * Helpers.
 */

/** A body that never arrives, and fails as its request is aborted, as a real one does. */
function holdBody(signal: AbortSignal): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      signal.addEventListener('abort', () => controller.error(signal.reason));
    }
  });
}
