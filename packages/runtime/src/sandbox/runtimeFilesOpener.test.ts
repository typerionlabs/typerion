import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {PINNED_BYTES, copyBytes} from '#/runtimeFiles.fixture.ts';
import type * as RuntimeFiles from '#/runtimeFiles.ts';
import {createRuntimeFilesOpener} from '#/sandbox/runtimeFilesOpener.ts';
import type {RuntimeFileRequest} from '#/schemas/runtimeFiles.ts';

vi.mock('#/runtimeFiles.ts', async importOriginal => {
  const {TEST_FILE: file} = await import('#/runtimeFiles.fixture.ts');
  const actual = await importOriginal<typeof RuntimeFiles>();
  return {...actual, findRuntimeFile: (key: string) => (key === file.key ? file : undefined)};
});

/*
 * Tests.
 */

afterEach(() => {
  vi.useRealTimers();
});

describe('createRuntimeFilesOpener', () => {
  test("asks the app once, however many runtimes start, and reads on the app's port", async () => {
    const request = vi.fn();
    const fetchUpstream = vi.fn(async () => copyBytes(PINNED_BYTES));
    const opener = createRuntimeFilesOpener({request, fetchUpstream, onFallback: vi.fn()});
    const python = opener.open();
    const r = opener.open();
    const {port1, port2} = new MessageChannel();
    port2.addEventListener('message', event => {
      port2.postMessage({id: (event.data as RuntimeFileRequest).id, bytes: copyBytes(PINNED_BYTES)});
    });
    port2.start();
    opener.receive(port1);
    const reader = await python;
    expect(await r).toBe(reader);
    expect(new Uint8Array(await reader.read('webr/R.wasm'))).toEqual(PINNED_BYTES);
    expect(fetchUpstream).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);
    port1.close();
    port2.close();
  });

  test('reads from the CDN when the app has no port, or never answers', async () => {
    const fetchUpstream = vi.fn(async () => copyBytes(PINNED_BYTES));
    const onFallback = vi.fn();
    const none = createRuntimeFilesOpener({request: () => {}, fetchUpstream, onFallback});
    const answered = none.open();
    none.receive(undefined);
    await (await answered).read('webr/R.wasm');

    vi.useFakeTimers();
    const silent = createRuntimeFilesOpener({request: () => {}, fetchUpstream, onFallback});
    const waiting = silent.open();
    await vi.runAllTimersAsync();
    vi.useRealTimers();
    await (await waiting).read('webr/R.wasm');

    expect(fetchUpstream).toHaveBeenCalledTimes(2);
    expect(onFallback).not.toHaveBeenCalled();
  });
});
