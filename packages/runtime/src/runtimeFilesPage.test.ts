import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {OTHER_BYTES, PINNED_BYTES, copyBytes} from '#/runtimeFiles.fixture.ts';
import type * as RuntimeFiles from '#/runtimeFiles.ts';
import {RUNTIME_FILES_PORT_MESSAGE, RUNTIME_FILES_READY_MESSAGE} from '#/runtimeFiles.ts';
import {startRuntimeFilesPage} from '#/runtimeFilesPage.ts';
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

/*
 * Tests.
 */

afterEach(() => {
  vi.unstubAllGlobals();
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

  test('acknowledges a request at once, then answers its checked bytes from its own origin, sent with no credentials', async () => {
    const readFile = stubOwnFiles(async () => new Response(copyBytes(PINNED_BYTES)));
    const answers = await ask({id: 7, key: 'webr/R.wasm'});
    expect(answers[0]).toEqual({id: 7, accepted: true});
    expect(new Uint8Array((answers[1] as {bytes: ArrayBuffer}).bytes)).toEqual(PINNED_BYTES);
    expect(readFile).toHaveBeenCalledWith('/webr/0.6.0/R.wasm', {credentials: 'omit'});
  });

  test('refuses a key no release lists, without reading anything', async () => {
    const readFile = stubOwnFiles(async () => new Response(copyBytes(PINNED_BYTES)));
    const answers = await ask({id: 7, key: 'webr/../../secret'});
    expect(answers[1]).toEqual({id: 7, error: "webr/../../secret isn't a runtime file this origin serves."});
    expect(readFile).not.toHaveBeenCalled();
  });

  test("refuses bytes that aren't the pinned ones, and a failed read", async () => {
    stubOwnFiles(async () => new Response(copyBytes(OTHER_BYTES)));
    expect((await ask({id: 7, key: 'webr/R.wasm'}))[1]).toEqual({
      id: 7,
      error: "webr/R.wasm on this origin doesn't match its pinned hash."
    });
    stubOwnFiles(async () => new Response('', {status: 404}));
    expect((await ask({id: 7, key: 'webr/R.wasm'}))[1]).toEqual({
      id: 7,
      error: "webr/R.wasm couldn't be read: Error: HTTP 404"
    });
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

function stubOwnFiles(answer: () => Promise<Response>) {
  const readFile = vi.fn(answer);
  vi.stubGlobal('fetch', readFile);
  return readFile;
}

/** Both answers to one request on a port the app handed the page. */
async function ask(request: object): Promise<RuntimeFileAnswer[]> {
  const page = startPage();
  const channel = new MessageChannel();
  page.send({
    source: page.parent,
    origin: APP_ORIGIN,
    data: RUNTIME_FILES_PORT_MESSAGE,
    ports: [channel.port1]
  });
  const answers: RuntimeFileAnswer[] = [];
  await new Promise<void>(resolve => {
    channel.port2.addEventListener('message', event => {
      answers.push(event.data as RuntimeFileAnswer);
      if (answers.length === 2) {
        resolve();
      }
    });
    channel.port2.start();
    channel.port2.postMessage(request);
  });
  channel.port1.close();
  channel.port2.close();
  return answers;
}

/** The first answer on the channel, or undefined when none arrives within a short wait. */
async function askOnce(channel: MessageChannel, request: object): Promise<unknown> {
  const answer = await new Promise(resolve => {
    setTimeout(() => resolve(undefined), 50);
    channel.port2.addEventListener('message', event => resolve(event.data));
    channel.port2.start();
    channel.port2.postMessage(request);
  });
  channel.port1.close();
  channel.port2.close();
  return answer;
}
