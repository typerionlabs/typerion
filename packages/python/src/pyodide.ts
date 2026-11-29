import {PYODIDE_URL, readPyodideDistribution, readPyodideFile} from '#/distribution.ts';
import type {CheckedFileReader} from '#/distribution.ts';
import type {Pyodide} from '#/types/pyodide.ts';

export type {Pyodide} from '#/types/pyodide.ts';

/*
 * Types.
 */

type PyodideModule = {
  readonly loadPyodide: (options: Readonly<Record<string, unknown>>) => Promise<Pyodide>;
};

/*
 * Constants.
 */

const WASM_URL = `${PYODIDE_URL}pyodide.asm.wasm`;

/**
 * Every interpreter artifact and its package catalog is checked before any downloaded code runs, by
 * this module, or by `readCheckedFile` when given.
 * @sideEffect Downloads and instantiates Python, temporarily serving its checked Wasm through fetch.
 */
export async function loadPyodide(
  fetchFile: typeof fetch = fetch,
  readCheckedFile?: CheckedFileReader,
  onBoundary?: (stage: 'cached assets checked') => void
): Promise<Pyodide> {
  const [loader, module, wasm, stdlib, distribution] = await Promise.all([
    readPyodideFile('loader', fetchFile, readCheckedFile),
    readPyodideFile('module', fetchFile, readCheckedFile),
    readPyodideFile('wasm', fetchFile, readCheckedFile),
    readPyodideFile('stdlib', fetchFile, readCheckedFile),
    readPyodideDistribution(fetchFile, readCheckedFile)
  ]);
  onBoundary?.('cached assets checked');
  const loaderUrl = createBlobUrl(loader, 'text/javascript');
  const moduleUrl = createBlobUrl(module, 'text/javascript');
  const stdlibUrl = createBlobUrl(stdlib, 'application/zip');
  const networkFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    if (computeRequestUrl(input) === WASM_URL) {
      return Promise.resolve(new Response(wasm, {headers: {'Content-Type': 'application/wasm'}}));
    }
    return networkFetch(input, init);
  };
  try {
    const {loadPyodide: load} = (await import(/* @vite-ignore */ loaderUrl)) as PyodideModule;
    const {default: createPyodideModule} = (await import(/* @vite-ignore */ moduleUrl)) as {
      readonly default: unknown;
    };
    return await load({
      indexURL: PYODIDE_URL,
      packageBaseUrl: PYODIDE_URL,
      createPyodideModule,
      stdLibURL: stdlibUrl,
      lockFileContents: distribution.lock
    });
  } finally {
    globalThis.fetch = networkFetch;
    for (const url of [loaderUrl, moduleUrl, stdlibUrl]) {
      URL.revokeObjectURL(url);
    }
  }
}

/*
 * Helpers.
 */

/** @sideEffect Creates a blob URL whose owner revokes it after interpreter startup. */
function createBlobUrl(bytes: ArrayBuffer, type: string): string {
  return URL.createObjectURL(new Blob([bytes], {type}));
}

function computeRequestUrl(input: string | Request | URL): string {
  if (input instanceof Request) {
    return input.url;
  }
  return input instanceof URL ? input.href : input;
}
