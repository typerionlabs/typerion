/*
 * The shared runtime files origin on this machine: the runtime's page, filled to take the app as its
 * one parent, and each pinned Python and R file at its served path, from a store its caller chooses.
 * Every file the store gives is checked against its pin before it is served.
 */

import {createServer} from 'node:http';
import type {IncomingMessage, Server, ServerResponse} from 'node:http';

import {computeTailnetOrigin} from '@typerionlabs/config/tailnet';
import type {Tailnet} from '@typerionlabs/config/tailnet';
import {computeSandboxPolicy, fillSandboxConfig, readSandboxFile} from '@typerionlabs/runtime/pages';
import type {SandboxConfig} from '@typerionlabs/runtime/pages';
import {
  checkHasPinnedHash,
  RUNTIME_FILES,
  RUNTIME_FILES_DIR,
  RUNTIME_FILES_PAGE_PATH
} from '@typerionlabs/runtime/runtime-files';
import type {RuntimeFile} from '@typerionlabs/runtime/runtime-files';

import {APP_HOSTNAME, computeAppOrigin} from '#/lib/origins.ts';
import {listen, listenIpv6} from '#/server/listen.ts';

/*
 * Types.
 */

type ServedFile = {
  readonly content: Buffer | string;
  readonly headers: Readonly<Record<string, string>>;
};

/** Where the server gets each pinned file's bytes, and when it asks. */
export type RuntimeFileStore = {
  /**
   * `at-start` reads every file as the server starts, so a frame finds each one waiting. `on-request`
   * reads a file only once a frame first asks for it, so a language nobody runs downloads nothing.
   */
  readonly fill: 'at-start' | 'on-request';
  /**
   * The file's bytes as they arrive, so a frame sees a download's progress. The pin is checked once the
   * last one is in, before the file is served whole or its streamed answer completes.
   * @throws When the file can't be had, such as with no network and no copy kept.
   */
  readonly read: (file: RuntimeFile) => AsyncIterable<Uint8Array>;
};

type PinnedReader = {
  /** The file once it's in and matches its pin, or `undefined` when it can't be had. */
  readonly read: (file: RuntimeFile) => Promise<ServedFile | undefined>;
  /** Answers `response` with the file, streamed when this ask starts its download. */
  readonly serve: (file: RuntimeFile, response: ServerResponse) => void;
};

/*
 * Constants.
 */

const LOCAL_HOSTNAME_SUFFIX = '.localhost';

/** Each served path names one release, so its bytes never change. */
const IMMUTABLE = 'public, max-age=31536000, immutable';

const PINNED_HEADERS = {'Content-Type': 'application/octet-stream', 'Cache-Control': IMMUTABLE};

const NOT_FOUND = 404;

const MISDIRECTED = 421;

const PURPOSE = 'its runtime files';

/*
 * Helpers.
 */

/**
 * The port this machine serves the runtime files origin on, or undefined when `origin` is unset or
 * names another machine's.
 */
export function readLocalRuntimeFilesPort(origin: string | undefined): number | undefined {
  const url = origin === undefined || origin === '' ? undefined : URL.parse(origin);
  if (url?.protocol !== 'http:' || !url.hostname.endsWith(LOCAL_HOSTNAME_SUFFIX) || url.port === '') {
    return undefined;
  }
  return Number(url.port);
}

/**
 * Serves the runtime files origin `origin` for the app at `appPort`, and at `tailnet`'s name when one is
 * configured, the same parents the sandbox pages take. It listens at once and serves each pinned file
 * once `store` gives it, so a start with no network still serves the page, and the app reads what is
 * missing from its CDN. `downloads` settles once every file `at-start` asks for is in or has failed,
 * each failure warned. `root` is where the runtime's page is built.
 * @sideEffect Listens on `127.0.0.1` and `[::1]` at the origin's port, and reads files from `store`.
 * @throws When the page isn't built, or the port is taken.
 */
export async function startRuntimeFilesServer(
  appPort: number,
  origin: string,
  store: RuntimeFileStore,
  options: {readonly tailnet?: Tailnet; readonly root?: string} = {}
): Promise<{readonly servers: readonly Server[]; readonly downloads: Promise<void>}> {
  const {host, port} = new URL(origin);
  const root = options.root ?? RUNTIME_FILES_DIR;
  const appOrigins = [computeAppOrigin(appPort)];
  if (options.tailnet !== undefined) {
    appOrigins.push(computeTailnetOrigin(options.tailnet, appPort));
  }
  const files = new Map<string, ServedFile>([[RUNTIME_FILES_PAGE_PATH, readPage({appOrigins}, root)]]);
  const pinnedReader = createPinnedReader(files, store);
  const handler = (request: IncomingMessage, response: ServerResponse): void => {
    response.setHeader('Origin-Agent-Cluster', '?1');
    if (request.headers.host !== host) {
      response.writeHead(MISDIRECTED).end();
      return;
    }
    const pathname = URL.parse(request.url ?? '/', origin)?.pathname ?? '';
    const file = files.get(pathname) ?? readBuiltFile(pathname, root);
    if (file !== undefined) {
      response.writeHead(200, file.headers).end(file.content);
      return;
    }
    const pinned = store.fill === 'on-request' ? findPinnedFile(pathname) : undefined;
    if (pinned === undefined) {
      response.writeHead(NOT_FOUND).end();
      return;
    }
    pinnedReader.serve(pinned, response);
  };
  const server = createServer(handler);
  await listen(server, Number(port), APP_HOSTNAME, PURPOSE);
  const ipv6 = await listenIpv6(handler, Number(port), PURPOSE);
  const downloads =
    store.fill === 'at-start'
      ? Promise.all(RUNTIME_FILES.map(pinnedReader.read)).then(() => undefined)
      : Promise.resolve();
  return {servers: ipv6 === undefined ? [server] : [server, ipv6], downloads};
}

/**
 * The page, its tag filled to take `config`'s app origins, with its policy.
 * @throws When the page isn't built.
 */
function readPage(config: SandboxConfig, root: string): ServedFile {
  const page = readSandboxFile(RUNTIME_FILES_PAGE_PATH, root);
  if (page === undefined) {
    throw new Error(
      `The runtime files page isn't built at ${root}. Run \`bun run --filter @typerionlabs/runtime build\`.`
    );
  }
  const headers = {
    'Content-Type': page.contentType,
    'Content-Security-Policy': computeSandboxPolicy(RUNTIME_FILES_PAGE_PATH, config)
  };
  return {content: fillSandboxConfig(page.content.toString('utf8'), config), headers};
}

/**
 * Reads a pinned file from `store` once at a time, and adds it to `files` once it matches its pin. The
 * ask that starts a download gets its bytes as they arrive, and its answer ends only once the pin
 * matches: on a mismatch the connection is cut, so no reader takes the bytes as the file. Asks during a
 * download wait for it whole. A file that can't be had is warned about and left out, so the page answers
 * that it has none, and the next ask tries again.
 * @sideEffect The reader reads `store`, writes `files`, answers responses and warns of each failure.
 */
function createPinnedReader(files: Map<string, ServedFile>, store: RuntimeFileStore): PinnedReader {
  const pending = new Map<string, Promise<ServedFile | undefined>>();
  const start = (
    file: RuntimeFile,
    onChunk?: (chunk: Uint8Array) => void
  ): Promise<ServedFile | undefined> => {
    const reading = readChecked(file, store, files, onChunk).finally(() => pending.delete(file.servedPath));
    pending.set(file.servedPath, reading);
    return reading;
  };
  const read = (file: RuntimeFile): Promise<ServedFile | undefined> =>
    pending.get(file.servedPath) ?? start(file);
  const serve = (file: RuntimeFile, response: ServerResponse): void => {
    const active = pending.get(file.servedPath);
    if (active !== undefined) {
      void active.then(served => answerWhole(response, served));
      return;
    }
    const streaming = start(file, chunk => {
      if (!response.headersSent) {
        response.writeHead(200, PINNED_HEADERS);
      }
      response.write(chunk);
    });
    void streaming.then(served => {
      if (!response.headersSent) {
        answerWhole(response, served);
        return;
      }
      if (served === undefined) {
        response.destroy();
        return;
      }
      response.end();
    });
  };
  return {read, serve};
}

/**
 * The file from `store`, once every byte is in and they match its pin.
 * @sideEffect Reads `store`, passes each chunk to `onChunk`, writes `files`, and warns of a failure.
 */
async function readChecked(
  file: RuntimeFile,
  store: RuntimeFileStore,
  files: Map<string, ServedFile>,
  onChunk: ((chunk: Uint8Array) => void) | undefined
): Promise<ServedFile | undefined> {
  try {
    const chunks: Uint8Array[] = [];
    for await (const chunk of store.read(file)) {
      chunks.push(chunk);
      onChunk?.(chunk);
    }
    const content = Buffer.concat(chunks);
    if (!(await checkHasPinnedHash(toArrayBuffer(content), file))) {
      throw new Error(`${file.url} isn't the file Typerion pinned.`);
    }
    const served = {content, headers: PINNED_HEADERS};
    files.set(file.servedPath, served);
    return served;
  } catch (error) {
    console.warn(
      `The runtime files origin can't serve ${file.key}, so it loads from its CDN: ${String(error)}`
    );
    return undefined;
  }
}

/** @sideEffect Answers `response` with the whole file, or that there is none. */
function answerWhole(response: ServerResponse, served: ServedFile | undefined): void {
  if (served === undefined) {
    response.writeHead(NOT_FOUND).end();
    return;
  }
  response.writeHead(200, served.headers).end(served.content);
}

function findPinnedFile(pathname: string): RuntimeFile | undefined {
  return RUNTIME_FILES.find(file => file.servedPath === pathname);
}

/** A built script or license beside the page. Its name holds its content's hash, so it never changes. */
function readBuiltFile(pathname: string, root: string): ServedFile | undefined {
  const file = readSandboxFile(pathname, root);
  if (file === undefined) {
    return undefined;
  }
  return {content: file.content, headers: {'Content-Type': file.contentType, 'Cache-Control': IMMUTABLE}};
}

function toArrayBuffer(bytes: Buffer): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
