/*
 * Pyodide, at one exact release, from its CDN. Every file of its core runs only once its bytes match
 * the hash pinned here, and the lock it reads is one of those files, so each package it loads is held
 * to the hash that lock pins too.
 */

import {fetchPinnedFile} from '#/sandbox/pinnedFiles.ts';

/*
 * Types.
 */

/** What this lane reads of Pyodide. */
export type Pyodide = {
  readonly globals: {readonly get: (name: string) => unknown};
  readonly runPython: (code: string) => unknown;
  readonly toPy: (value: unknown) => unknown;
  readonly FS: {
    readonly analyzePath: (path: string) => {readonly exists: boolean};
    readonly open: (path: string, flags: 'w') => unknown;
    readonly write: (
      stream: unknown,
      bytes: Uint8Array,
      offset: number,
      length: number,
      position: number
    ) => number;
    readonly close: (stream: unknown) => void;
    readonly chmod: (path: string, mode: number) => void;
    readonly unlink: (path: string) => void;
  };
  readonly loadPackagesFromImports: (
    code: string,
    options: {
      readonly messageCallback: (message: string) => void;
      readonly errorCallback: (message: string) => void;
    }
  ) => Promise<unknown>;
  readonly setStdout: (options: {readonly batched: (text: string) => void}) => void;
  readonly setStderr: (options: {readonly batched: (text: string) => void}) => void;
};

type PyodideModule = {readonly loadPyodide: (options: Readonly<Record<string, unknown>>) => Promise<Pyodide>};

/*
 * Constants.
 */

/** One Pyodide release, which fixes the version of every package it provides. */
const PYODIDE_URL = 'https://cdn.jsdelivr.net/pyodide/v314.0.7/full/';

/**
 * The SHA-256 of each file of Pyodide's core, in base64. To move to a new release, change
 * `PYODIDE_URL`, download each file from it, and pin `openssl dgst -sha256 -binary <file> | base64`.
 * Check too that the release's `loadPyodide` still takes the options `loadPyodide` passes it.
 */
const PYODIDE_HASHES = {
  loader: 'bx1g979Sm+swDw9HmDySHTmCNjZAuiCvDjjv3dvGYQk=',
  module: '983I7OgGeM63EvjmXr5tOoMgOhgMOZhl9JYSoFFpNjU=',
  wasm: 'zDbjyrBP38mmP/E+tS6uK5Eb9GwCXMeygfOUvT3h1eY=',
  stdlib: '+hlX5XdwaPxPdDf5bYYK4vvpwZcyugbITgBOwW3X3Xo=',
  lock: 'XcL8EZEIvBSMdFfchudnW1yH4cr9QgucNMHq73s2wBA='
} as const;

const PYODIDE_FILE_NAMES: Readonly<Record<keyof typeof PYODIDE_HASHES, string>> = {
  loader: 'pyodide.mjs',
  module: 'pyodide.asm.mjs',
  wasm: 'pyodide.asm.wasm',
  stdlib: 'python_stdlib.zip',
  lock: 'pyodide-lock.json'
};

const WASM_URL = `${PYODIDE_URL}${PYODIDE_FILE_NAMES.wasm}`;

/** How Pyodide reports a package it couldn't load, on the line before the reason. */
const PACKAGE_FAILURE_PATTERN = /^The following error occurred while loading (.+):$/;

/** What Pyodide's every call throws once it failed past recovery. */
const FATAL_PATTERN = /Pyodide already (?:fatally failed|exited)/;

/**
 * Pyodide, from its checked files. Each runs from a blob of its checked bytes, or is handed to Pyodide
 * as its contents, so nothing of its core comes from the CDN unchecked. Pyodide fetches its wasm itself,
 * by URL, so for the length of the load that one URL answers with the checked bytes.
 * @sideEffect Downloads Pyodide, and swaps `self.fetch` while it starts.
 * @throws When a file doesn't arrive or doesn't match its hash, naming it.
 */
export async function loadPyodide(): Promise<Pyodide> {
  const [loader, module, wasm, stdlib, lock] = await Promise.all(
    (['loader', 'module', 'wasm', 'stdlib', 'lock'] as const).map(file =>
      fetchPinnedFile({url: `${PYODIDE_URL}${PYODIDE_FILE_NAMES[file]}`, sha256: PYODIDE_HASHES[file]})
    )
  );
  const loaderUrl = createBlobUrl(loader, 'text/javascript');
  const moduleUrl = createBlobUrl(module, 'text/javascript');
  const stdlibUrl = createBlobUrl(stdlib, 'application/zip');
  const networkFetch = self.fetch;
  self.fetch = (input, init) => {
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
      lockFileContents: JSON.parse(new TextDecoder().decode(lock)) as unknown
    });
  } finally {
    self.fetch = networkFetch;
    for (const url of [loaderUrl, moduleUrl, stdlibUrl]) {
      URL.revokeObjectURL(url);
    }
  }
}

/*
 * Helpers.
 */

/** Whether Pyodide failed past recovery, so its Worker must end. */
export function checkIsFatal(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  return 'pyodide_fatal_error' in error || FATAL_PATTERN.test(String((error as Error).message));
}

/**
 * What Pyodide wrote as it loaded a cell's packages: each failure as `Python couldn't load numpy: …`,
 * and every other line as it is.
 */
export function readPackageFailures(lines: readonly string[]): {
  readonly failures: readonly string[];
  readonly others: readonly string[];
} {
  const failures: string[] = [];
  const others: string[] = [];
  for (const [index, line] of lines.entries()) {
    const failed = PACKAGE_FAILURE_PATTERN.exec(line)?.[1];
    if (failed !== undefined) {
      failures.push(`Python couldn't load ${failed}: ${lines[index + 1] ?? 'Pyodide gave no reason.'}`);
    } else if (!PACKAGE_FAILURE_PATTERN.test(lines[index - 1] ?? '')) {
      others.push(line);
    }
  }
  return {failures, others};
}

/** @sideEffect Creates a blob URL, which the caller revokes. */
function createBlobUrl(bytes: ArrayBuffer, type: string): string {
  return URL.createObjectURL(new Blob([bytes], {type}));
}

function computeRequestUrl(input: RequestInfo | URL): string {
  if (input instanceof Request) {
    return input.url;
  }
  return input instanceof URL ? input.href : input;
}
