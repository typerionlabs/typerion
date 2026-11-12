import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {STALL_MS} from '#/sandbox/moduleLoad.ts';
import {checkPinnedHash, fetchPinnedFile} from '#/sandbox/pinnedFiles.ts';

/*
 * Constants.
 */

const FILE = {url: 'https://cdn.example/lib.js', sha256: 'n4bQgYhMfWWaL+qgxVrQFaO/TxsrC4Is0V1sFbDwCgg='};

/** The pinned file's bytes, in parts, as a slow line delivers them. */
const PARTS = ['te', 'st'];

/*
 * Tests.
 */

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('fetchPinnedFile', () => {
  test('fails a file whose bytes stop arriving, naming it and why', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => Promise.resolve(holdBody(init.signal!, [])));

    const loading = fetchPinnedFile(FILE);
    const failure = expect(loading).rejects.toThrow(
      `https://cdn.example/lib.js didn't load: nothing arrived for ${STALL_MS / 1000} seconds.`
    );
    await vi.advanceTimersByTimeAsync(STALL_MS);

    await failure;
  });

  test('takes a file whose bytes keep arriving, however long the whole takes', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) =>
      Promise.resolve(holdBody(init.signal!, PARTS, STALL_MS - 1))
    );

    const loading = fetchPinnedFile(FILE);
    await vi.advanceTimersByTimeAsync(PARTS.length * STALL_MS);

    expect(new TextDecoder().decode(await loading)).toBe('test');
  });
});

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

/**
 * A response whose body delivers `parts`, each `everyMs` after the last, and then closes, or, with no
 * parts, never arrives. Its body fails as the request is aborted, as a real one does.
 */
function holdBody(signal: AbortSignal, parts: readonly string[], everyMs = 0): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      signal.addEventListener('abort', () => controller.error(signal.reason));
      if (parts.length === 0) {
        return;
      }
      for (const [index, part] of parts.entries()) {
        setTimeout(() => controller.enqueue(new TextEncoder().encode(part)), (index + 1) * everyMs);
      }
      setTimeout(() => controller.close(), parts.length * everyMs);
    }
  });
  return new Response(body);
}
