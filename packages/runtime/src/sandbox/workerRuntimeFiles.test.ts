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

type Scope = Parameters<typeof receiveRuntimeFiles>[0] & {readonly send: (data: unknown) => void};

/*
 * Constants.
 */

const ORIGIN = 'https://abc.sandbox.example';

const OTHER_FILE = {url: 'https://webr.cdn.example/v0.6.0/R.js', sha256: TEST_FILE.sha256};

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
  test('without a port, fetches every file from its CDN and leaves a loader to check its own', async () => {
    const runtimeFiles = receiveRuntimeFiles(createScope());
    const network = stubNetwork();
    expect(new Uint8Array(await runtimeFiles.readPinnedFile(TEST_FILE))).toEqual(PINNED_BYTES);
    expect(network).toHaveBeenCalledWith(TEST_FILE.url, expect.anything());
    expect(runtimeFiles.readCheckedFile()).toBeUndefined();
  });

  test("with the frame's port, reads a listed file through the frame by its key, and others as before", async () => {
    const scope = createScope();
    const runtimeFiles = receiveRuntimeFiles(scope);
    const asked: RuntimeFileRequest[] = [];
    scope.send({value: {type: 'runtime-files', port: createFrame(asked)}});
    const network = stubNetwork();

    const readChecked = runtimeFiles.readCheckedFile();
    expect(readChecked).toBeDefined();
    expect(new Uint8Array(await readChecked!(TEST_FILE))).toEqual(PINNED_BYTES);
    await runtimeFiles.readPinnedFile(OTHER_FILE);
    expect(asked.map(request => request.key)).toEqual(['webr/R.wasm']);
    expect(network.mock.calls.map(([url]) => url)).toEqual([OTHER_FILE.url]);
  });

  test("fails a listed file with the frame's reason when the frame has none", async () => {
    const scope = createScope();
    const runtimeFiles = receiveRuntimeFiles(scope);
    const channel = new MessageChannel();
    channels.push(channel);
    channel.port2.addEventListener('message', event => {
      const {id} = event.data as RuntimeFileRequest;
      channel.port2.postMessage({id, progress: 10});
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

/** A Worker's global scope with no Cache Storage. */
function createScope(): Scope {
  const target = new EventTarget();
  return {
    addEventListener: target.addEventListener.bind(target) as Scope['addEventListener'],
    location: {origin: ORIGIN} as Location,
    send: data => target.dispatchEvent(new MessageEvent('message', {data}))
  };
}

/** The CDN, answering every URL with the pinned bytes. */
function stubNetwork() {
  const network = vi.fn(async (_url: string, _init?: RequestInit) => new Response(copyBytes(PINNED_BYTES)));
  vi.stubGlobal('fetch', network);
  return network;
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
