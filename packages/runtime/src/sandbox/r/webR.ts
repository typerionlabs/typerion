/*
 * webR, R compiled to WebAssembly, at one exact release, from its CDN at run time. webR is GPL-3, so
 * Typerion never bundles it. Every file of webR is used only once its bytes match the hash pinned for
 * it: each is handed to webR as a blob of its checked bytes, and its Worker reaches no file of webR's
 * that isn't one of them.
 */

import {fetchPinnedFile} from '#/sandbox/pinnedFiles.ts';
import {bootWebRWorker, computeSha256} from '#/sandbox/r/webRBoot.ts';
import type {BootConfig} from '#/sandbox/r/webRBoot.ts';
import {WEBR_LAZY_HASHES} from '#/sandbox/r/webRLazyFiles.ts';

/*
 * Types.
 */

/** What this lane reads of webR. */
export type WebR = {
  readonly init: () => Promise<void>;
  /** Ends webR's Worker, busy or not. */
  readonly close: () => void;
  readonly evalRVoid: (code: string) => Promise<void>;
  readonly evalRString: (code: string) => Promise<string>;
  readonly Shelter: new () => Promise<Shelter>;
  readonly FS: {
    readonly writeFile: (path: string, data: Uint8Array, flags?: 'w' | 'a') => Promise<unknown>;
    readonly mount: (
      type: 'WORKERFS',
      options: {
        readonly packages: readonly {readonly blob: Uint8Array; readonly metadata: unknown}[];
      },
      mountpoint: string
    ) => Promise<unknown>;
  };
};

export type Shelter = {
  readonly REnvironment: new (bindings: Readonly<Record<string, string>>) => Promise<unknown>;
  readonly captureR: (
    code: string,
    options: {readonly env: unknown; readonly withAutoprint: false; readonly captureGraphics: false}
  ) => Promise<{
    readonly result: {readonly toJs: () => Promise<unknown>};
    readonly output: readonly {readonly type: string; readonly data: unknown}[];
  }>;
  readonly purge: () => Promise<void>;
};

type WebRModule = {
  readonly WebR: new (options: {
    readonly baseUrl: string;
    readonly repoUrl: string;
    readonly channelType: number;
    readonly interactive: false;
  }) => WebR;
  readonly ChannelType: {readonly PostMessage: number};
};

type CoreFile = keyof typeof WEBR_HASHES;

/*
 * Constants.
 */

/** One webR release, which fixes R's version and the version of every package R ships with. */
export const WEBR_VERSION = '0.6.0';

export const WEBR_URL = `https://webr.r-wasm.org/v${WEBR_VERSION}/`;

/**
 * The SHA-256 of each file webR loads as it starts, in base64, by its path under `WEBR_URL`. To move to
 * a new release, change `WEBR_VERSION`, download each file from `WEBR_URL`, and pin
 * `openssl dgst -sha256 -binary <file> | base64`. The CDN sends `R.wasm` gzipped, so its hash is of the
 * file a browser decodes. Check too that the new release's Worker still loads these files, by these
 * names, and pin the files it reads later in `WEBR_LAZY_HASHES`.
 */
export const WEBR_HASHES = {
  'webr.mjs': 'TATTJA3mzT5/WeCBdWFo+qhWb4qLlyUUAHcJOYFcNEo=',
  'webr-worker.js': 'xkKC9eFbUe9HPiZUggMxP4aCCMiYiyx738IsVzDeQYs=',
  'R.js': 'FirbUpER1zmzfvG5+Inrevvk+zKI+KWBZs1tCwT9c3Y=',
  'R.wasm': 'XfRZ+yItMy41jPCOQBnA4RQ5hXntjGIkK/zO7agSIro=',
  'libRblas.so': '2DFJbMHR4nSFGUOaDqUJupZrVtsQ0TEy21IzGicKrHQ=',
  'libRlapack.so': '34yjM3VPDdlXFd9Df25tYz5P+/8BdryxHBX+Pl3U44c='
} as const;

const CORE_FILES = Object.keys(WEBR_HASHES) as readonly CoreFile[];

const CONTENT_TYPES: Readonly<Record<CoreFile, string>> = {
  'webr.mjs': 'text/javascript',
  'webr-worker.js': 'text/javascript',
  'R.js': 'text/javascript',
  'R.wasm': 'application/wasm',
  'libRblas.so': 'application/wasm',
  'libRlapack.so': 'application/wasm'
};

/**
 * Where webR is told its files are: a path on this origin that nothing serves. webR starts its Worker
 * from a URL on its own origin as it is, so `loadWebR` can give it a Worker of checked bytes, and the
 * Worker asks for each of its files under this path, which only the checked bytes answer.
 */
const PINNED_PATH = '/typerion-webr/';

/** Where R's own installers are told their repository is, under `PINNED_PATH`. */
const REPO_PATH = 'repo/';

/**
 * webR, from its checked files, started with R's own packages and nothing else. `onCrash` hears an
 * error nothing in webR's Worker caught. Aborting `signal` closes its child, even during initialization.
 * @sideEffect Downloads webR, starts its Worker, and swaps `self.Worker` while webR starts it.
 * @throws When a file doesn't arrive or doesn't match its hash, naming it, or when R doesn't start.
 */
export async function loadWebR(onCrash: (reason: string) => void, signal: AbortSignal): Promise<WebR> {
  signal.throwIfAborted();
  const fetched = await Promise.all(
    CORE_FILES.map(async file => {
      const bytes = await fetchPinnedFile({url: `${WEBR_URL}${file}`, sha256: WEBR_HASHES[file]});
      return [file, bytes] as const;
    })
  );
  signal.throwIfAborted();
  const blobUrls = new Map(
    fetched.map(([file, bytes]) => [
      file,
      URL.createObjectURL(new Blob([bytes], {type: CONTENT_TYPES[file]}))
    ])
  );
  const pinnedBase = `${self.location.origin}${PINNED_PATH}`;
  const workerUrl = URL.createObjectURL(
    new Blob([computeWorkerScript(pinnedBase, blobUrls)], {type: 'text/javascript'})
  );
  const OwnWorker = self.Worker;
  const webRWorker = `${pinnedBase}webr-worker.js`;
  const owned: {
    webR: WebR | undefined;
    worker: Worker | undefined;
    hasReleasedResources: boolean;
  } = {webR: undefined, worker: undefined, hasReleasedResources: false};
  const reportCrash = (event: ErrorEvent): void => {
    if (!signal.aborted) {
      onCrash(event.message);
    }
  };
  const closeOwned = (): void => {
    const webR = owned.webR;
    const worker = owned.worker;
    owned.webR = undefined;
    owned.worker = undefined;
    worker?.removeEventListener('error', reportCrash);
    if (webR !== undefined) {
      webR.close();
      return;
    }
    worker?.terminate();
  };
  const releaseResources = (): void => {
    if (owned.hasReleasedResources) {
      return;
    }
    owned.hasReleasedResources = true;
    self.Worker = OwnWorker;
    URL.revokeObjectURL(workerUrl);
    for (const url of blobUrls.values()) {
      URL.revokeObjectURL(url);
    }
  };
  const cancellation: {reject?: (reason: unknown) => void} = {};
  const aborted = new Promise<never>((_resolve, reject) => {
    cancellation.reject = reject;
  });
  const abort = (): void => {
    try {
      closeOwned();
    } finally {
      releaseResources();
      cancellation.reject?.(signal.reason);
    }
  };
  signal.addEventListener('abort', abort, {once: true});
  self.Worker = class extends OwnWorker {
    constructor(url: string | URL, options?: WorkerOptions) {
      const isWebR = String(url) === webRWorker;
      super(isWebR ? workerUrl : url, options);
      if (isWebR) {
        owned.worker = this;
        if (signal.aborted) {
          closeOwned();
          return;
        }
        this.addEventListener('error', reportCrash);
      }
    }
  };
  try {
    const moduleUrl = blobUrls.get('webr.mjs') ?? '';
    const {WebR, ChannelType} = (await Promise.race([
      import(/* @vite-ignore */ moduleUrl),
      aborted
    ])) as WebRModule;
    signal.throwIfAborted();
    // The sandbox isn't cross-origin isolated, so webR talks to its Worker by `postMessage`.
    // R's own installers read their repository under the pinned path too, where the boot refuses
    // every file, so a package installs only through the checked install a cell's first use runs.
    const webR = new WebR({
      baseUrl: pinnedBase,
      repoUrl: `${pinnedBase}${REPO_PATH}`,
      channelType: ChannelType.PostMessage,
      interactive: false
    });
    owned.webR = webR;
    signal.throwIfAborted();
    // `close()` leaves initialization and requests pending, so cancellation cannot await them.
    await Promise.race([webR.init(), aborted]);
    signal.throwIfAborted();
    return webR;
  } catch (error) {
    signal.removeEventListener('abort', abort);
    closeOwned();
    throw error;
  } finally {
    releaseResources();
  }
}

/*
 * Helpers.
 */

/**
 * The script webR's Worker starts from: `bootWebRWorker`, from its own source, given its config as
 * JSON. Only URLs and hashes this file made go into the config.
 */
function computeWorkerScript(pinnedBase: string, blobUrls: ReadonlyMap<CoreFile, string>): string {
  const config: BootConfig = {
    pinnedBase,
    cdnBase: WEBR_URL,
    routes: [...blobUrls].map(([file, url]) => [`${pinnedBase}${file}`, url]),
    lazyHashes: Object.entries(WEBR_LAZY_HASHES)
  };
  return `"use strict";\n(${bootWebRWorker.toString()})(${JSON.stringify(config)}, ${computeSha256.toString()});\n`;
}
