import type {AsyncDuckDB} from '@duckdb/duckdb-wasm';

import {fetchPinnedFile} from '#/sandbox/pinnedFiles.ts';
import SQL_WORKER from '#/sandbox/sql/sqlWorker.js?raw';
import {MAX_ERROR_LENGTH} from '#/schemas/messages.ts';

/*
 * Types.
 */

export type SqlDatabase = {
  readonly database: AsyncDuckDB;
  readonly failed: Promise<never>;
  readonly dispose: () => void;
};

/*
 * Constants.
 */

// The registry's latest tag is a development build. 1.32.0 is its latest stable release.
const BASE = 'https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@1.32.0/dist/';
const WORKER = {
  url: `${BASE}duckdb-browser-eh.worker.js`,
  sha256: '+KtytrkLOtgwd9R0JtSpnV2aTH4Hy6GivjfWVa3Hwas='
};
const WASM = {url: `${BASE}duckdb-eh.wasm`, sha256: 'TCIb+lnBHyTb11DnDJC5JS7KbuxWM5Nuai7HZuVf2Hk='};
// The extension must match this release's DuckDB 1.4.3 engine and exception-handling ABI.
const JSON_EXTENSION = {
  url: 'https://extensions.duckdb.org/v1.4.3/wasm_eh/json.duckdb_extension.wasm',
  sha256: 'uZcnbI4VzD697aNA1z0V3BxPR1WtKBKARRywoveTAuk='
};

/**
 * SQL's engine yields the network to engines that load beside it, such as Python's, since a query
 * usually reads what their cells make.
 */
const ENGINE_FILE_FETCH = {priority: 'low'} as const;

/** @sideEffect Loads the pinned client chunk and verified engine files, then starts SQL's Worker. */
export async function loadSqlDatabase(signal?: AbortSignal): Promise<SqlDatabase> {
  const [duckdb, workerBytes, wasmBytes, jsonBytes] = await Promise.all([
    import('@duckdb/duckdb-wasm'),
    fetchPinnedFile(WORKER, ENGINE_FILE_FETCH),
    fetchPinnedFile(WASM, ENGINE_FILE_FETCH),
    fetchPinnedFile(JSON_EXTENSION, ENGINE_FILE_FETCH)
  ]);
  signal?.throwIfAborted();
  const workerUrl = URL.createObjectURL(new Blob([workerBytes], {type: 'text/javascript'}));
  const wasm = URL.createObjectURL(new Blob([wasmBytes], {type: 'application/wasm'}));
  const jsonUrl = URL.createObjectURL(new Blob([jsonBytes], {type: 'application/wasm'}));
  const assets = {workerUrl, wasmUrl: wasm, jsonUrl, extensionUrl: JSON_EXTENSION.url};
  const script = URL.createObjectURL(
    new Blob([`globalThis.__typerionSqlAssets = ${JSON.stringify(assets)};\n`, SQL_WORKER], {
      type: 'text/javascript'
    })
  );
  const urls = [workerUrl, wasm, jsonUrl, script];
  const worker = startWorker(script, urls);
  const failure = {reject: (_error: Error): void => undefined};
  // The ES2023 target predates Promise.withResolvers.
  const failed = new Promise<never>((_resolve, reject) => {
    failure.reject = reject;
  });
  void failed.catch(() => undefined);
  const crash = (reason: string): void => {
    worker.terminate();
    failure.reject(new Error(`SQL stopped unexpectedly: ${reason}`.slice(0, MAX_ERROR_LENGTH)));
  };
  worker.addEventListener('error', event => {
    event.preventDefault();
    crash(describeWorkerFailure(event));
  });
  worker.addEventListener('messageerror', () => crash("The DuckDB Worker's reply couldn't be read."));
  const database = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  try {
    await Promise.race([database.instantiate(wasm), failed]);
    await Promise.race([
      database.open({
        maximumThreads: 1,
        allowUnsignedExtensions: false,
        opfs: {fileHandling: 'manual'}
      }),
      failed
    ]);
    const connection = await Promise.race([database.connect(), failed]);
    try {
      await Promise.race([
        connection.query(
          'set global autoinstall_known_extensions=false; set global autoload_known_extensions=false; load json'
        ),
        failed
      ]);
    } finally {
      await Promise.race([connection.close(), failed]);
    }
    return {
      database,
      failed,
      dispose: () => {
        crash('This SQL runtime was disposed.');
        void database.terminate();
      }
    };
  } catch (error) {
    worker.terminate();
    throw error;
  } finally {
    for (const url of urls) {
      URL.revokeObjectURL(url);
    }
  }
}

/*
 * Helpers.
 */

/** @sideEffect Starts SQL's Worker and releases its Blob URLs if startup fails. */
function startWorker(script: string, urls: readonly string[]): Worker {
  try {
    return new Worker(script);
  } catch (error) {
    for (const url of urls) {
      URL.revokeObjectURL(url);
    }
    throw new Error(`SQL's Worker couldn't start: ${String(error)}`);
  }
}

function describeWorkerFailure(event: ErrorEvent): string {
  return event.message === '' ? 'The DuckDB Worker failed to load.' : event.message;
}
