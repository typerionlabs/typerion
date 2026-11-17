/*
 * The shared runtime files origin on this machine, when `VITE_RUNTIME_FILES_ORIGIN` names one under
 * `localhost`: the runtime's page, filled to take the app as its one parent, and each pinned Python and
 * R file at its served path. Each file downloads once into a cache beside the build, checked against
 * its pin, so a later start reads it from disk.
 */

import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import type {IncomingMessage, Server, ServerResponse} from 'node:http';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';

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

/*
 * Constants.
 */

/** Gitignored with the rest of the build, so no runtime's bytes are ever committed. */
const CACHE_DIR = fileURLToPath(new URL('../../dist/runtime-files-cache/', import.meta.url));

const LOCAL_HOSTNAME_SUFFIX = '.localhost';

/** Each served path names one release, so its bytes never change. */
const IMMUTABLE = 'public, max-age=31536000, immutable';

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
 * Serves the runtime files origin `origin` for the app at `appPort`, once every file is in the cache.
 * @sideEffect Downloads each file the cache lacks, and listens on `127.0.0.1` and `[::1]` at its port.
 * @throws When a download doesn't match its pin, the page isn't built, or the port is taken.
 */
export async function startRuntimeFilesServer(appPort: number, origin: string): Promise<readonly Server[]> {
  const {host, port} = new URL(origin);
  const files = await serveRuntimeFiles({appOrigins: [computeAppOrigin(appPort)]});
  const handler = (request: IncomingMessage, response: ServerResponse): void => {
    if (request.headers.host !== host) {
      response.writeHead(MISDIRECTED).end();
      return;
    }
    const pathname = URL.parse(request.url ?? '/', origin)?.pathname ?? '';
    const file = files.get(pathname) ?? readBuiltFile(pathname);
    if (file === undefined) {
      response.writeHead(NOT_FOUND).end();
      return;
    }
    response.writeHead(200, file.headers).end(file.content);
  };
  const server = createServer(handler);
  await listen(server, Number(port), APP_HOSTNAME, PURPOSE);
  const ipv6 = await listenIpv6(handler, Number(port), PURPOSE);
  return ipv6 === undefined ? [server] : [server, ipv6];
}

/**
 * The page, filled, and every pinned file, by the path each is served at.
 * @sideEffect Downloads each file the cache lacks.
 * @throws When the page isn't built, or a download doesn't match its pin.
 */
async function serveRuntimeFiles(config: SandboxConfig): Promise<ReadonlyMap<string, ServedFile>> {
  const page = readSandboxFile(RUNTIME_FILES_PAGE_PATH, RUNTIME_FILES_DIR);
  if (page === undefined) {
    throw new Error(
      `The runtime files page isn't built at ${RUNTIME_FILES_DIR}. Run \`bun run --filter @typerionlabs/runtime build\`.`
    );
  }
  const pinned = await Promise.all(
    RUNTIME_FILES.map(async file => {
      const content = await readCachedFile(file);
      const headers = {'Content-Type': 'application/octet-stream', 'Cache-Control': IMMUTABLE};
      return [file.servedPath, {content, headers}] satisfies [string, ServedFile];
    })
  );
  const pageHeaders = {
    'Content-Type': page.contentType,
    'Content-Security-Policy': computeSandboxPolicy(RUNTIME_FILES_PAGE_PATH, config)
  };
  const filledPage = fillSandboxConfig(page.content.toString('utf8'), config);
  return new Map<string, ServedFile>([
    ...pinned,
    [RUNTIME_FILES_PAGE_PATH, {content: filledPage, headers: pageHeaders}]
  ]);
}

/** A built script or license beside the page. Its name holds its content's hash, so it never changes. */
function readBuiltFile(pathname: string): ServedFile | undefined {
  const file = readSandboxFile(pathname, RUNTIME_FILES_DIR);
  if (file === undefined) {
    return undefined;
  }
  return {content: file.content, headers: {'Content-Type': file.contentType, 'Cache-Control': IMMUTABLE}};
}

/**
 * The file's bytes from the cache, or else from its URL, kept in the cache.
 * @sideEffect Reads the cache, and downloads and writes a file it lacks or holds with other bytes.
 * @throws When the download doesn't match its pin.
 */
async function readCachedFile(file: RuntimeFile): Promise<Buffer> {
  const path = join(CACHE_DIR, file.servedPath);
  const cached = await readFile(path).catch(() => undefined);
  if (cached !== undefined && (await checkHasPinnedHash(toArrayBuffer(cached), file))) {
    return cached;
  }
  const response = await fetch(file.url);
  if (!response.ok) {
    throw new Error(`${file.url} didn't download: it answered ${response.status}.`);
  }
  const bytes = await response.arrayBuffer();
  if (!(await checkHasPinnedHash(bytes, file))) {
    throw new Error(`${file.url} isn't the file Typerion pinned.`);
  }
  await mkdir(dirname(path), {recursive: true});
  await writeFile(path, Buffer.from(bytes));
  return Buffer.from(bytes);
}

function toArrayBuffer(bytes: Buffer): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
