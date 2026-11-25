import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {createBarrier} from '#/barrier.fixture.ts';
import {OTHER_BYTES, PINNED_BYTES, copyBytes} from '#/runtimeFiles.fixture.ts';
import type * as RuntimeFiles from '#/runtimeFiles.ts';
import {RUNTIME_FILES_PORT_MESSAGE, RUNTIME_FILES_READY_MESSAGE} from '#/runtimeFiles.ts';
import {startRuntimeFilesPage} from '#/runtimeFilesPage.ts';
import {STALL_MS} from '#/sandbox/moduleLoad.ts';
import type {RuntimeFileAnswer} from '#/schemas/runtimeFiles.ts';

vi.mock('#/runtimeFiles.ts', async importOriginal => {
  const {TEST_FILE} = await import('#/runtimeFiles.fixture.ts');
  const actual = await importOriginal<typeof RuntimeFiles>();
  return {
    ...actual,
    findRuntimeFile: (key: string) => (key === TEST_FILE.key ? TEST_FILE : undefined)
  };
});

/*
 * Types.
 */

type Page = {
  readonly posted: unknown[];
  readonly parent: unknown;
  readonly send: (message: {source: unknown; origin: string; data: unknown; ports: MessagePort[]}) => void;
};

/*
 * Constants.
 */

const APP_ORIGIN = 'https://typerion.example';

const ports: MessagePort[] = [];

/** The page's own bound on requests waiting at once. */
const MAX_WAITING_REQUESTS = 64;

const PORT_DRAINED = 'test-port-drained';

/*
 * Tests.
 */

afterEach(() => {
  vi.unstubAllGlobals();
  for (const port of ports.splice(0)) {
    port.close();
  }
});

describe('startRuntimeFilesPage', () => {
  test('tells its parent it has started, on the app origin only', () => {
    const page = startPage();
    expect(page.posted).toEqual([[RUNTIME_FILES_READY_MESSAGE, APP_ORIGIN]]);
  });

  test("serves a port only from its own parent, on the app's origin", async () => {
    stubOwnFiles(async () => new Response(copyBytes(PINNED_BYTES)));
    const page = startPage();
    const {parent} = page;
    const refused = [
      {source: {}, origin: APP_ORIGIN, data: RUNTIME_FILES_PORT_MESSAGE},
      {source: parent, origin: 'https://other.example', data: RUNTIME_FILES_PORT_MESSAGE},
      {source: parent, origin: APP_ORIGIN, data: 'something else'}
    ];
    for (const message of refused) {
      const channel = new MessageChannel();
      page.send({...message, ports: [channel.port1]});
      expect(await askOnce(channel, {id: 1, key: 'webr/R.wasm'})).toBeUndefined();
    }
  });

  test('greets each port it takes, then acknowledges a request at once and answers its checked bytes', async () => {
    const readFile = stubOwnFiles(async () => new Response(copyBytes(PINNED_BYTES)));
    const port = await openPort(startPage());
    const answers = await askOn(port, {id: 7, key: 'webr/R.wasm'});
    expect(answers[0]).toEqual({id: 7, accepted: true});
    expect(new Uint8Array((answers.at(-1) as {bytes: ArrayBuffer}).bytes)).toEqual(PINNED_BYTES);
    expect(readFile).toHaveBeenCalledWith(
      '/webr/0.6.0/R.wasm',
      expect.objectContaining({credentials: 'omit'})
    );
  });

  test('refuses a key no release lists, without reading anything', async () => {
    const readFile = stubOwnFiles(async () => new Response(copyBytes(PINNED_BYTES)));
    const answers = await askOn(await openPort(startPage()), {id: 7, key: 'webr/../../secret'});
    expect(answers.at(-1)).toEqual({
      id: 7,
      error: "webr/../../secret isn't a runtime file this origin serves."
    });
    expect(readFile).not.toHaveBeenCalled();
  });

  test("refuses bytes that aren't the pinned ones, and a failed read", async () => {
    stubOwnFiles(async () => new Response(copyBytes(OTHER_BYTES)));
    const port = await openPort(startPage());
    expect((await askOn(port, {id: 7, key: 'webr/R.wasm'})).at(-1)).toMatchObject({
      id: 7,
      error: expect.stringContaining("isn't the file Typerion pinned")
    });
    stubOwnFiles(async () => new Response('', {status: 404}));
    expect((await askOn(port, {id: 8, key: 'webr/R.wasm'})).at(-1)).toMatchObject({
      id: 8,
      error: expect.stringContaining('404')
    });
  });

  test('reports progress while bytes arrive, before it answers', async () => {
    stubOwnFiles(async () => new Response(streamParts([PINNED_BYTES.slice(0, 4), PINNED_BYTES.slice(4)])));
    const answers = await askOn(await openPort(startPage()), {id: 7, key: 'webr/R.wasm'});
    expect(answers.map(answer => Object.keys(answer).at(-1))).toEqual(['accepted', 'progress', 'bytes']);
  });

  test('fails a read whose bytes stop arriving, so the frame hears why rather than waiting', async () => {
    vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
    try {
      // A body that never arrives, which fails once its request is aborted, as a browser's does.
      vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
        const signal = init.signal as AbortSignal;
        const body = new ReadableStream({
          start: controller => signal.addEventListener('abort', () => controller.error(signal.reason))
        });
        return new Response(body);
      });
      const port = await openPort(startPage());
      const answer = {last: undefined as RuntimeFileAnswer | undefined};
      void askOn(port, {id: 7, key: 'webr/R.wasm'}).then(answers => {
        answer.last = answers.at(-1);
      });
      // The request crosses a port, which no fake timer moves, before the page's watch starts.
      while (answer.last === undefined) {
        await new Promise(resolve => setImmediate(resolve));
        await vi.advanceTimersByTimeAsync(STALL_MS);
      }
      expect(answer.last).toMatchObject({id: 7, error: expect.stringContaining('nothing arrived')});
    } finally {
      vi.useRealTimers();
    }
  });

  test('shares one read of a file among every port that asks for it at once', async () => {
    const readFile = stubOwnFiles(async () => new Response(copyBytes(PINNED_BYTES)));
    const page = startPage();
    const [first, second] = await Promise.all([openPort(page), openPort(page)]);
    const answers = await Promise.all([
      askOn(first, {id: 1, key: 'webr/R.wasm'}),
      askOn(second, {id: 1, key: 'webr/R.wasm'})
    ]);
    for (const answer of answers) {
      expect(new Uint8Array((answer.at(-1) as {bytes: ArrayBuffer}).bytes)).toEqual(PINNED_BYTES);
    }
    expect(readFile).toHaveBeenCalledTimes(1);
  });

  test('refuses a request past its overall bound while others wait, however many frames ask', async () => {
    const release = {open: (): void => undefined};
    stubOwnFiles(
      () =>
        new Promise<Response>(resolve => {
          release.open = () => resolve(new Response(copyBytes(PINNED_BYTES)));
        })
    );
    const page = startPage();
    const framePorts = await Promise.all(
      Array.from({length: MAX_WAITING_REQUESTS + 1}, () => openPort(page))
    );
    const admitted = createBarrier<void>();
    const accepted = {count: 0};
    const waiting = framePorts.slice(1).map(port =>
      askOn(port, {id: 1, key: 'webr/R.wasm'}, () => {
        accepted.count += 1;
        if (accepted.count === MAX_WAITING_REQUESTS) {
          admitted.resolve();
        }
      })
    );
    await admitted.promise;
    const refused = await askOn(framePorts[0] as MessagePort, {id: 1, key: 'webr/R.wasm'});
    expect(refused).toEqual([
      {id: 1, error: 'This page is answering too many requests to take webr/R.wasm.'}
    ]);
    release.open();
    for (const answers of await Promise.all(waiting)) {
      expect(answers.at(-1)).toHaveProperty('bytes');
    }
  });

  test('refuses a second request for a file a port is already waiting on', async () => {
    const release = {open: (): void => undefined};
    stubOwnFiles(
      () =>
        new Promise<Response>(resolve => {
          release.open = () => resolve(new Response(copyBytes(PINNED_BYTES)));
        })
    );
    const port = await openPort(startPage());
    const first = askOn(port, {id: 1, key: 'webr/R.wasm'});
    const second = await askOn(port, {id: 2, key: 'webr/R.wasm'});
    expect(second).toEqual([{id: 2, error: 'webr/R.wasm is already being read for this frame.'}]);
    release.open();
    expect((await first).at(-1)).toHaveProperty('bytes');
  });
});

/*
 * Helpers.
 */

function startPage(): Page {
  const posted: unknown[] = [];
  const listeners: ((event: MessageEvent) => void)[] = [];
  const parent = {postMessage: (...args: unknown[]) => posted.push(args)};
  startRuntimeFilesPage(
    {parent, addEventListener: (_type, listener) => listeners.push(listener)} as Parameters<
      typeof startRuntimeFilesPage
    >[0],
    APP_ORIGIN
  );
  return {
    posted,
    parent,
    send: message => {
      for (const listener of listeners) {
        listener(message as unknown as MessageEvent);
      }
    }
  };
}

function stubOwnFiles(answer: (url: string, init?: RequestInit) => Promise<Response>) {
  const readFile = vi.fn(answer);
  vi.stubGlobal('fetch', readFile);
  return readFile;
}

/** A port the app handed the page, once the page has greeted it. */
async function openPort(page: Page): Promise<MessagePort> {
  const channel = new MessageChannel();
  const greeting = new Promise<void>(resolve => {
    const onGreeting = (event: MessageEvent): void => {
      if (event.data === RUNTIME_FILES_READY_MESSAGE) {
        channel.port2.removeEventListener('message', onGreeting);
        resolve();
      }
    };
    channel.port2.addEventListener('message', onGreeting);
  });
  channel.port2.start();
  page.send({
    source: page.parent,
    origin: APP_ORIGIN,
    data: RUNTIME_FILES_PORT_MESSAGE,
    ports: [channel.port1]
  });
  await greeting;
  ports.push(channel.port1, channel.port2);
  return channel.port2;
}

/** Every answer to one request, through its last, which holds its bytes or why there are none. */
function askOn(
  port: MessagePort,
  request: {readonly id: number; readonly key: string},
  onAccepted?: () => void
): Promise<RuntimeFileAnswer[]> {
  const answers: RuntimeFileAnswer[] = [];
  return new Promise(resolve => {
    const onAnswer = (event: MessageEvent<RuntimeFileAnswer>): void => {
      if (event.data.id !== request.id) {
        return;
      }
      answers.push(event.data);
      if ('accepted' in event.data) {
        onAccepted?.();
      }
      if ('bytes' in event.data || 'error' in event.data) {
        port.removeEventListener('message', onAnswer);
        resolve(answers);
      }
    };
    port.addEventListener('message', onAnswer);
    port.postMessage(request);
  });
}

/** A body that arrives in `parts`, as a network delivers a large file. */
function streamParts(parts: readonly Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start: controller => {
      for (const part of parts) {
        controller.enqueue(part);
      }
      controller.close();
    }
  });
}

/** The first answer before a marker drains both directions of the port's message queue. */
async function askOnce(channel: MessageChannel, request: object): Promise<unknown> {
  const drained = createBarrier<void>();
  const state: {answer: unknown} = {answer: undefined};
  channel.port2.addEventListener('message', event => {
    if (event.data === PORT_DRAINED) {
      drained.resolve();
    } else if (state.answer === undefined) {
      state.answer = event.data;
    }
  });
  channel.port1.addEventListener('message', () => channel.port1.postMessage(PORT_DRAINED), {once: true});
  channel.port1.start();
  channel.port2.start();
  channel.port2.postMessage(request);
  await drained.promise;
  channel.port1.close();
  channel.port2.close();
  return state.answer;
}
