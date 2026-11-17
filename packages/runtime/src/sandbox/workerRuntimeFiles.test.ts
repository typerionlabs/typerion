import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {PINNED_BYTES, TEST_FILE, copyBytes} from '#/runtimeFiles.fixture.ts';
import type * as RuntimeFiles from '#/runtimeFiles.ts';
import {receiveRuntimeFiles} from '#/sandbox/workerRuntimeFiles.ts';
import type {RuntimeFileRequest} from '#/schemas/runtimeFiles.ts';

vi.mock('#/runtimeFiles.ts', async importOriginal => {
  const {TEST_FILE: file} = await import('#/runtimeFiles.fixture.ts');
  const actual = await importOriginal<typeof RuntimeFiles>();
  return {...actual, RUNTIME_FILES: [file]};
});

/*
 * Types.
 */

type Scope = Parameters<typeof receiveRuntimeFiles>[0] & {
  readonly send: (data: unknown) => void;
  readonly network: ReturnType<typeof vi.fn>;
};

/*
 * Constants.
 */

const ORIGIN = 'https://abc.sandbox.example';

const OTHER_URL = 'https://webr.cdn.example/v0.6.0/R.js';

const channels: MessageChannel[] = [];

/*
 * Tests.
 */

afterEach(() => {
  for (const channel of channels.splice(0)) {
    channel.port1.close();
    channel.port2.close();
  }
  vi.unstubAllGlobals();
});

describe('receiveRuntimeFiles', () => {
  test('without a port, fetches every file as before, with no cache and no frame', async () => {
    const scope = createScope();
    const runtimeFiles = receiveRuntimeFiles(scope);
    await runtimeFiles.fetchFile(TEST_FILE.url);
    expect(scope.network).toHaveBeenCalledWith(TEST_FILE.url, undefined);
    const pinnedFetch = vi.fn(async () => new Response(copyBytes(PINNED_BYTES)));
    vi.stubGlobal('fetch', pinnedFetch);
    expect(new Uint8Array(await runtimeFiles.readPinnedFile(TEST_FILE))).toEqual(PINNED_BYTES);
    expect(pinnedFetch).toHaveBeenCalledWith(TEST_FILE.url, expect.anything());
  });

  test("with the frame's port, reads a listed file through the frame by its key, and others as before", async () => {
    const scope = createScope();
    const runtimeFiles = receiveRuntimeFiles(scope);
    const asked: RuntimeFileRequest[] = [];
    scope.send({value: {type: 'runtime-files', port: createFrame(asked)}});

    const response = await runtimeFiles.fetchFile(TEST_FILE.url);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PINNED_BYTES);
    expect(new Uint8Array(await runtimeFiles.readPinnedFile(TEST_FILE))).toEqual(PINNED_BYTES);
    await runtimeFiles.fetchFile(OTHER_URL);
    expect(asked.map(request => request.key)).toEqual(['webr/R.wasm', 'webr/R.wasm']);
    expect(scope.network.mock.calls).toEqual([[OTHER_URL, undefined]]);
  });

  test("fails a listed file with the frame's reason when the frame has none", async () => {
    const scope = createScope();
    const runtimeFiles = receiveRuntimeFiles(scope);
    const channel = new MessageChannel();
    channels.push(channel);
    channel.port2.addEventListener('message', event => {
      const {id} = event.data as RuntimeFileRequest;
      channel.port2.postMessage({id, error: 'https://webr.cdn.example/v0.6.0/R.wasm answered 503.'});
    });
    channel.port2.start();
    scope.send({value: {type: 'runtime-files', port: channel.port1}});
    await expect(runtimeFiles.readPinnedFile(TEST_FILE)).rejects.toThrow('R.wasm answered 503.');
  });
});

/*
 * Helpers.
 */

/** A Worker's global scope with no Cache Storage, whose own `fetch` is the network. */
function createScope(): Scope {
  const target = new EventTarget();
  const network = vi.fn(async () => new Response('from the network'));
  return {
    addEventListener: target.addEventListener.bind(target) as Scope['addEventListener'],
    location: {origin: ORIGIN} as Location,
    fetch: network as unknown as typeof fetch,
    send: data => target.dispatchEvent(new MessageEvent('message', {data})),
    network
  };
}

/** A frame answering each request on its port with the pinned bytes, noting each. */
function createFrame(asked: RuntimeFileRequest[]): MessagePort {
  const channel = new MessageChannel();
  channels.push(channel);
  channel.port2.addEventListener('message', event => {
    const request = event.data as RuntimeFileRequest;
    asked.push(request);
    channel.port2.postMessage({id: request.id, bytes: copyBytes(PINNED_BYTES)});
  });
  channel.port2.start();
  return channel.port1;
}
