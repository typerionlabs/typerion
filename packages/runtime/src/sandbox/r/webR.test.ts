import {afterEach, describe, expect, test, vi} from 'vite-plus/test';

import {loadWebR} from '#/sandbox/r/webR.ts';

/*
 * Constants.
 */

const CDN = 'https://webr.r-wasm.org/v0.6.0/';

const CORE_FILES = ['webr.mjs', 'webr-worker.js', 'R.js', 'R.wasm', 'libRblas.so', 'libRlapack.so'];

const WEBR_TEST_TIMEOUT_MS = 120_000;

/*
 * Tests.
 */

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('loadWebR', () => {
  test("refuses a CDN's file that isn't the one pinned, before any of webR runs", async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      asked.push(url);
      return Promise.resolve(new Response('globalThis.ranWebR = true;'));
    });

    await expect(loadWebR(() => undefined, new AbortController().signal)).rejects.toThrow(
      "isn't the file Typerion pinned"
    );
    expect(asked).toEqual(CORE_FILES.map(file => `${CDN}${file}`));
    expect('ranWebR' in globalThis).toBe(false);
  });

  test('does no loading for an already-disposed lifetime', async () => {
    const lifetime = new AbortController();
    const fetch = vi.spyOn(globalThis, 'fetch');
    lifetime.abort(new Error('Already disposed.'));

    await expect(loadWebR(() => undefined, lifetime.signal)).rejects.toThrow('Already disposed.');
    expect(fetch).not.toHaveBeenCalled();
  });

  test(
    'cannot construct a late child when disposed while checked core files arrive',
    async () => {
      const lifetime = new AbortController();
      const networkFetch = globalThis.fetch;
      const created = vi.spyOn(URL, 'createObjectURL');
      vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
        const response = await networkFetch(input, init);
        if (input === `${CDN}webr.mjs`) {
          lifetime.abort(new Error('Disposed during download.'));
        }
        return response;
      });

      await expect(loadWebR(() => undefined, lifetime.signal)).rejects.toThrow('Disposed during download.');
      expect(created).not.toHaveBeenCalled();
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'closes its actual child and rejects without an init response, restoring loader resources',
    async () => {
      const lifetime = new AbortController();
      const gate = gateWorkerInit(undefined);
      const created = vi.spyOn(URL, 'createObjectURL');
      const revoked = vi.spyOn(URL, 'revokeObjectURL');
      const loading = loadWebR(() => undefined, lifetime.signal);
      const failed = expect(loading).rejects.toThrow('Disposed during init.');
      const worker = await gate.initialized;
      const terminated = vi.spyOn(worker, 'terminate');
      try {
        lifetime.abort(new Error('Disposed during init.'));
        expect(terminated).toHaveBeenCalledTimes(1);
        expect(globalThis.Worker).toBe(gate.workerConstructor);
        expect(new Set(revoked.mock.calls.map(([url]) => url))).toEqual(
          new Set(created.mock.results.map(({value}) => value))
        );
        await failed;
      } finally {
        worker.terminate();
      }
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'closes a real child acquired while its constructor cancels the lifetime',
    async () => {
      const lifetime = new AbortController();
      const NativeWorker = globalThis.Worker;
      const terminated = vi.fn();
      const gate = gateWorkerInit(worker => {
        vi.spyOn(worker, 'terminate').mockImplementation(() => {
          NativeWorker.prototype.terminate.call(worker);
          terminated();
        });
        lifetime.abort(new Error('Disposed during construction.'));
      });
      const loading = loadWebR(() => undefined, lifetime.signal);
      const failed = expect(loading).rejects.toThrow('Disposed during construction.');
      const worker = await gate.initialized;
      try {
        await failed;
        expect(terminated).toHaveBeenCalled();
      } finally {
        worker.terminate();
      }
    },
    WEBR_TEST_TIMEOUT_MS
  );

  test(
    'closes a failed initialization and detaches its crash listener',
    async () => {
      const lifetime = new AbortController();
      const gate = gateWorkerInit(undefined);
      const onCrash = vi.fn();
      const created = vi.spyOn(URL, 'createObjectURL');
      const revoked = vi.spyOn(URL, 'revokeObjectURL');
      const loading = loadWebR(onCrash, lifetime.signal);
      const failed = expect(loading).rejects.toThrow('initialising');
      const worker = await gate.initialized;
      const terminated = vi.spyOn(worker, 'terminate');
      try {
        worker.dispatchEvent(new ErrorEvent('error', {message: 'Startup failed.'}));
        await failed;
        expect(terminated).toHaveBeenCalledTimes(1);
        expect(globalThis.Worker).toBe(gate.workerConstructor);
        expect(new Set(revoked.mock.calls.map(([url]) => url))).toEqual(
          new Set(created.mock.results.map(({value}) => value))
        );
        worker.onerror = null;
        onCrash.mockClear();
        worker.dispatchEvent(new ErrorEvent('error', {message: 'Late failure.'}));
        expect(onCrash).not.toHaveBeenCalled();
      } finally {
        lifetime.abort();
        worker.terminate();
      }
    },
    WEBR_TEST_TIMEOUT_MS
  );
});

/*
 * Helpers.
 */

/**
 * Holds only the native transport's init request. The pinned SDK still constructs and owns a real
 * Worker, but its initialization promise cannot settle unless the loader cancels it.
 * @sideEffect Wraps native Workers and holds their init messages.
 */
function gateWorkerInit(onConstruct: ((worker: Worker) => void) | undefined): {
  readonly initialized: Promise<Worker>;
  readonly workerConstructor: typeof Worker;
} {
  const OwnWorker = globalThis.Worker;
  const initialized = new Promise<Worker>(resolve => {
    vi.stubGlobal(
      'Worker',
      class extends OwnWorker {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          onConstruct?.(this);
        }
        override postMessage(message: unknown): void {
          if (
            typeof message === 'object' &&
            message !== null &&
            'type' in message &&
            message.type === 'init'
          ) {
            resolve(this);
            return;
          }
          super.postMessage(message);
        }
      }
    );
  });
  return {initialized, workerConstructor: globalThis.Worker};
}
