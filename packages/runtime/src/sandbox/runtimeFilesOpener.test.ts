import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {PINNED_BYTES, copyBytes} from '#/runtimeFiles.fixture.ts';
import type * as RuntimeFiles from '#/runtimeFiles.ts';
import {RUNTIME_FILES_LOAD_TIMEOUT_MS} from '#/runtimeFilesFrame.ts';
import {ANSWER_TIMEOUT_MS, createRuntimeFilesOpener} from '#/sandbox/runtimeFilesOpener.ts';
import type {RuntimeFileAnswer, RuntimeFileRequest} from '#/schemas/runtimeFiles.ts';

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

  test('closes a port the app sends after the wait, so the shared page frees it', async () => {
    vi.useFakeTimers();
    const opener = createRuntimeFilesOpener({request: () => {}, fetchUpstream: vi.fn(), onFallback: vi.fn()});
    const waiting = opener.open();
    await vi.advanceTimersByTimeAsync(ANSWER_TIMEOUT_MS);
    await waiting;
    vi.useRealTimers();
    const late = new MessageChannel();
    const closed = new Promise(resolve => late.port2.addEventListener('close', resolve));
    late.port2.start();
    opener.receive(late.port1);
    await closed;
    late.port2.close();
  });

  test("gives up on the app's answer only after the app has given up on the page, so it always hears one", () => {
    expect(RUNTIME_FILES_LOAD_TIMEOUT_MS).toBeLessThan(ANSWER_TIMEOUT_MS);
  });

  test("answers a Worker's requests with each file's bytes, or why there are none, asking the app once", async () => {
    const request = vi.fn();
    const fetchUpstream = vi.fn(async () => copyBytes(PINNED_BYTES));
    const opener = createRuntimeFilesOpener({request, fetchUpstream, onFallback: vi.fn()});
    const worker = new MessageChannel();
    opener.serve(worker.port1);
    const answering = askWorkerPort(worker.port2, [
      {id: 0, key: 'webr/R.wasm'},
      {id: 1, key: 'webr/other.wasm'}
    ]);
    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    opener.receive(undefined);
    const answers = await answering;
    expect(new Uint8Array((answers[0] as {bytes: ArrayBuffer}).bytes)).toEqual(PINNED_BYTES);
    expect(answers[1]).toEqual({id: 1, error: "webr/other.wasm isn't a pinned runtime file."});
    expect(request).toHaveBeenCalledTimes(1);
    worker.port1.close();
    worker.port2.close();
  });
});

/*
 * Helpers.
 */

/** Each answer on `port`, in the order of `requests`, once all have arrived. */
async function askWorkerPort(
  port: MessagePort,
  requests: readonly RuntimeFileRequest[]
): Promise<readonly RuntimeFileAnswer[]> {
  const answers = new Map<number, RuntimeFileAnswer>();
  await new Promise<void>(resolve => {
    port.addEventListener('message', event => {
      const answer = event.data as RuntimeFileAnswer;
      answers.set(answer.id, answer);
      if (answers.size === requests.length) {
        resolve();
      }
    });
    port.start();
    for (const request of requests) {
      port.postMessage(request);
    }
  });
  return requests.map(request => answers.get(request.id) as RuntimeFileAnswer);
}
