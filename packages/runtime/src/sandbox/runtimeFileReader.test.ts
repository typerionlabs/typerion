import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {createBarrier} from '#/barrier.fixture.ts';
import {OTHER_BYTES, PINNED_BYTES, TEST_FILE, copyBytes} from '#/runtimeFiles.fixture.ts';
import type * as RuntimeFiles from '#/runtimeFiles.ts';
import {createRuntimeFileReader} from '#/sandbox/runtimeFileReader.ts';
import type {RuntimeFileRequest} from '#/schemas/runtimeFiles.ts';

vi.mock('#/runtimeFiles.ts', async importOriginal => {
  const {TEST_FILE: file} = await import('#/runtimeFiles.fixture.ts');
  const actual = await importOriginal<typeof RuntimeFiles>();
  return {...actual, findRuntimeFile: (key: string) => (key === file.key ? file : undefined)};
});

/*
 * Constants.
 */

const channels: MessageChannel[] = [];

/*
 * Tests.
 */

afterEach(() => {
  vi.useRealTimers();
  for (const channel of channels.splice(0)) {
    channel.port1.close();
    channel.port2.close();
  }
});

describe('createRuntimeFileReader', () => {
  test('reads from the page, and never from the CDN, when its bytes match', async () => {
    const fetchUpstream = vi.fn(async () => copyBytes(PINNED_BYTES));
    const onFallback = vi.fn();
    const port = createPage(request => [
      {id: request.id, accepted: true},
      {id: request.id, bytes: copyBytes(PINNED_BYTES)}
    ]);
    const reader = createRuntimeFileReader({port, fetchUpstream, onFallback});
    expect(new Uint8Array(await reader.read('webr/R.wasm'))).toEqual(PINNED_BYTES);
    expect(fetchUpstream).not.toHaveBeenCalled();
    expect(onFallback).not.toHaveBeenCalled();
  });

  test("falls back to the CDN, and says why, when the page's bytes are wrong, it fails, or its answer is malformed", async () => {
    const fetchUpstream = vi.fn(async () => copyBytes(PINNED_BYTES));
    const onFallback = vi.fn();
    const answers: readonly ((id: number) => unknown)[] = [
      id => ({id, bytes: copyBytes(OTHER_BYTES)}),
      id => ({id, error: "webr/R.wasm couldn't be read"}),
      id => ({id, bytes: 'not bytes'})
    ];
    for (const answer of answers) {
      const port = createPage(request => [answer(request.id)]);
      const reader = createRuntimeFileReader({port, fetchUpstream, onFallback});
      expect(new Uint8Array(await reader.read('webr/R.wasm'))).toEqual(PINNED_BYTES);
    }
    expect(fetchUpstream).toHaveBeenCalledWith(TEST_FILE);
    expect(onFallback.mock.calls).toEqual([
      ['webr/R.wasm', "its bytes don't match their pinned hash"],
      ['webr/R.wasm', "webr/R.wasm couldn't be read"],
      ['webr/R.wasm', 'its answer was malformed']
    ]);
  });

  test('reads from the CDN with no page, without calling that a fallback', async () => {
    const onFallback = vi.fn();
    const reader = createRuntimeFileReader({
      port: undefined,
      fetchUpstream: async () => copyBytes(PINNED_BYTES),
      onFallback
    });
    expect(new Uint8Array(await reader.read('webr/R.wasm'))).toEqual(PINNED_BYTES);
    expect(onFallback).not.toHaveBeenCalled();
  });

  test("refuses the CDN's bytes too when they aren't the pinned ones, and a key no release lists", async () => {
    const reader = createRuntimeFileReader({
      port: undefined,
      fetchUpstream: async () => copyBytes(OTHER_BYTES),
      onFallback: vi.fn()
    });
    await expect(reader.read('webr/R.wasm')).rejects.toThrow(
      `${TEST_FILE.url} isn't the file Typerion pinned`
    );
    await expect(reader.read('webr/other.wasm')).rejects.toThrow(
      "webr/other.wasm isn't a pinned runtime file."
    );
  });

  test("falls back to the CDN when the page doesn't acknowledge in time, and asks it nothing more", async () => {
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    const sent = createBarrier<void>();
    const asked = vi.fn();
    const port = createPage(request => {
      asked(request);
      sent.resolve();
      return [];
    });
    const onFallback = vi.fn();
    const reader = createRuntimeFileReader({
      port,
      fetchUpstream: async () => copyBytes(PINNED_BYTES),
      onFallback,
      ackTimeoutMs: 50
    });
    const reading = reader.read('webr/R.wasm');
    await sent.promise;
    await vi.advanceTimersByTimeAsync(50);
    expect(new Uint8Array(await reading)).toEqual(PINNED_BYTES);
    await reader.read('webr/R.wasm');
    await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(1));
    expect(onFallback.mock.calls).toEqual([['webr/R.wasm', 'no answer within 50 ms']]);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  test('waits for slow bytes, with no timer, once the page has acknowledged', async () => {
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    const channel = new MessageChannel();
    channels.push(channel);
    channel.port2.addEventListener('message', event => {
      const {id} = event.data as RuntimeFileRequest;
      channel.port2.postMessage({id, accepted: true});
      // Past the acknowledgement window, so only an acknowledged request still waits for these bytes.
      setTimeout(() => channel.port2.postMessage({id, bytes: copyBytes(PINNED_BYTES)}), 1_000);
    });
    channel.port2.start();
    const acknowledged = waitForPortMessage(channel.port1);
    const fetchUpstream = vi.fn(async () => copyBytes(PINNED_BYTES));
    const onFallback = vi.fn();
    // Wide enough that a loaded machine still delivers the acknowledgement inside it.
    const reader = createRuntimeFileReader({
      port: channel.port1,
      fetchUpstream,
      onFallback,
      ackTimeoutMs: 500
    });
    const reading = reader.read('webr/R.wasm');
    await acknowledged;
    await vi.advanceTimersByTimeAsync(1000);
    expect(new Uint8Array(await reading)).toEqual(PINNED_BYTES);
    expect(fetchUpstream).not.toHaveBeenCalled();
    expect(onFallback).not.toHaveBeenCalled();
  });

  test('falls back to the CDN and stops asking when the page goes quiet after acknowledging', async () => {
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    const asked = vi.fn();
    const port = createPage(request => {
      asked(request);
      return [{id: request.id, accepted: true}];
    });
    const acknowledged = waitForPortMessage(port);
    const onFallback = vi.fn();
    const reader = createRuntimeFileReader({
      port,
      fetchUpstream: async () => copyBytes(PINNED_BYTES),
      onFallback,
      answerStallMs: 100
    });
    const reading = reader.read('webr/R.wasm');
    await acknowledged;
    await vi.advanceTimersByTimeAsync(100);
    expect(new Uint8Array(await reading)).toEqual(PINNED_BYTES);
    await reader.read('webr/R.wasm');
    expect(onFallback.mock.calls).toEqual([['webr/R.wasm', 'it stopped answering for 100 ms']]);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  test('keeps waiting past the quiet window while the page reports progress', async () => {
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    const incoming = createBarrier<number>();
    const channel = new MessageChannel();
    channels.push(channel);
    channel.port2.addEventListener('message', event => {
      const {id} = event.data as RuntimeFileRequest;
      channel.port2.postMessage({id, accepted: true});
      incoming.resolve(id);
    });
    channel.port2.start();
    const fetchUpstream = vi.fn(async () => copyBytes(PINNED_BYTES));
    const acknowledged = waitForPortMessage(channel.port1);
    const reader = createRuntimeFileReader({
      port: channel.port1,
      fetchUpstream,
      onFallback: vi.fn(),
      // Each gap between the page's messages is under it, and the whole read is over it.
      answerStallMs: 100
    });
    const reading = reader.read('webr/R.wasm');
    const id = await incoming.promise;
    await acknowledged;
    for (const progress of [60, 120, 180]) {
      const delivered = waitForPortMessage(channel.port1);
      await vi.advanceTimersByTimeAsync(60);
      channel.port2.postMessage({id, progress});
      await delivered;
    }
    await vi.advanceTimersByTimeAsync(60);
    channel.port2.postMessage({id, bytes: copyBytes(PINNED_BYTES)});
    expect(new Uint8Array(await reading)).toEqual(PINNED_BYTES);
    expect(fetchUpstream).not.toHaveBeenCalled();
  });

  test('falls back to the CDN at once when the page closes its port mid-file', async () => {
    const channel = new MessageChannel();
    channels.push(channel);
    channel.port2.addEventListener('message', event => {
      channel.port2.postMessage({id: (event.data as RuntimeFileRequest).id, accepted: true});
    });
    channel.port2.start();
    const acknowledged = waitForPortMessage(channel.port1);
    const onFallback = vi.fn();
    const reader = createRuntimeFileReader({
      port: channel.port1,
      fetchUpstream: async () => copyBytes(PINNED_BYTES),
      onFallback,
      answerStallMs: 60_000
    });
    const reading = reader.read('webr/R.wasm');
    await acknowledged;
    channel.port2.close();
    expect(new Uint8Array(await reading)).toEqual(PINNED_BYTES);
    expect(onFallback.mock.calls).toEqual([['webr/R.wasm', 'its port closed']]);
  });

  test('pairs each answer with its own request when several are in flight', async () => {
    const channel = new MessageChannel();
    channels.push(channel);
    const requests: RuntimeFileRequest[] = [];
    channel.port2.addEventListener('message', event => {
      requests.push(event.data as RuntimeFileRequest);
      if (requests.length < 2) {
        return;
      }
      // Answer in reverse order, the first with wrong bytes, so a reader that matched by arrival would
      // fall back for the wrong request.
      const [first, second] = requests;
      channel.port2.postMessage({id: second?.id, bytes: copyBytes(PINNED_BYTES)});
      channel.port2.postMessage({id: first?.id, error: 'first failed'});
    });
    channel.port2.start();
    const onFallback = vi.fn();
    const fetchUpstream = vi.fn(async () => copyBytes(PINNED_BYTES));
    const reader = createRuntimeFileReader({port: channel.port1, fetchUpstream, onFallback});
    await Promise.all([reader.read('webr/R.wasm'), reader.read('webr/R.wasm')]);
    expect(new Set(requests.map(request => request.id)).size).toBe(2);
    expect(onFallback.mock.calls).toEqual([['webr/R.wasm', 'first failed']]);
    expect(fetchUpstream).toHaveBeenCalledTimes(1);
  });
});

/*
 * Helpers.
 */

/** Waits for delivery before advancing the next virtual deadline. */
function waitForPortMessage(port: MessagePort): Promise<void> {
  const received = createBarrier<void>();
  port.addEventListener('message', () => received.resolve(), {once: true});
  return received.promise;
}

/** A page on the far end of a port, posting `answer`'s messages for each request. */
function createPage(answer: (request: RuntimeFileRequest) => readonly unknown[]): MessagePort {
  const channel = new MessageChannel();
  channels.push(channel);
  channel.port2.addEventListener('message', event => {
    for (const message of answer(event.data as RuntimeFileRequest)) {
      channel.port2.postMessage(message);
    }
  });
  channel.port2.start();
  return channel.port1;
}
