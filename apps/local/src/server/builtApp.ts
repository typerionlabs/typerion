/*
 * The built app on this machine, without Vite: its client files and server render on `127.0.0.1`, its
 * sandboxes on the next port, and the shared runtime files origin after them. Node's own `http` serves
 * it all, so it runs the same under Node and Bun.
 */

import {readdirSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import type {IncomingMessage, Server, ServerResponse} from 'node:http';
import {extname, join, relative, sep} from 'node:path';
import {Readable} from 'node:stream';
import {buffer} from 'node:stream/consumers';
import {pipeline} from 'node:stream/promises';
import type {ReadableStream as NodeReadableStream} from 'node:stream/web';
import {pathToFileURL} from 'node:url';

import {APP_HOSTNAME, computeAppOrigin, computeRuntimeFilesOrigin} from '#/lib/origins.ts';
import {close, listen} from '#/server/listen.ts';

export {close} from '#/server/listen.ts';
import {answerOffAppRequest, startIpv6Redirect} from '#/server/loopback.ts';
import {startRuntimeFilesServer} from '#/server/runtimeFilesServer.ts';
import type {RuntimeFileStore} from '#/server/runtimeFilesServer.ts';
import {startSandboxServer} from '#/server/sandboxServer.ts';

/*
 * Types.
 */

/** A folder whose notebook files the app keeps, and where it keeps their versions. */
export type NotebookFolderDirs = {
  readonly root: string;
  readonly historyRoot: string;
};

/** Where a built app's parts sit on disk. */
export type BuiltAppDirs = {
  /** The app build's `client` folder, served as files. */
  readonly client: string;
  /** The app build's server entry, whose `fetch` renders every request no file answers. */
  readonly serverEntry: string;
  /** The runtime's built sandbox pages. */
  readonly sandbox: string;
  /** The runtime's built runtime files page. */
  readonly runtimeFiles: string;
};

type RenderRequest = (request: Request) => Promise<Response>;

type ClientFiles = ReadonlyMap<string, string>;

type AppContent = {
  readonly appPort: number;
  readonly clientFiles: ClientFiles;
  readonly render: RenderRequest;
};

/*
 * Constants.
 */

/** Tells the app's server where the sandbox pages sit, since its bundle can't find their package. */
const SANDBOX_DIR_VARIABLE = 'TYPERION_SANDBOX_DIR';

/** Tell the app's server which folder of notebooks it keeps, where their history goes, and its origin. */
const FOLDER_VARIABLE = 'TYPERION_NOTEBOOK_FOLDER';
const HISTORY_VARIABLE = 'TYPERION_NOTEBOOK_HISTORY';
const ORIGIN_VARIABLE = 'TYPERION_APP_ORIGIN';

/** The build names every file under it by its content's hash, so its bytes never change. */
const HASHED_PREFIX = '/assets/';

const IMMUTABLE = 'public, max-age=31536000, immutable';

const REVALIDATE = 'no-cache';

const BODYLESS_METHODS: readonly string[] = ['GET', 'HEAD'];

const SERVER_ERROR = 500;

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.gz': 'application/gzip',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
};

const UNKNOWN_CONTENT_TYPE = 'application/octet-stream';

/*
 * Helpers.
 */

/**
 * Serves the built app at `appPort`, with its sandboxes and runtime files origin beside it. Each
 * companion starts before the app listens, so a taken port fails the start before the app's address is
 * given. A start that fails closes what it had started. With `folder`, the app keeps its notebooks there.
 * @sideEffect Sets the server's variables, loads the server entry, and listens on three ports.
 * @throws When a port is taken, or a part of the build is missing.
 */
export async function startBuiltApp(
  appPort: number,
  dirs: BuiltAppDirs,
  runtimeFiles: RuntimeFileStore,
  folder?: NotebookFolderDirs
): Promise<{readonly url: string; readonly servers: readonly Server[]}> {
  process.env[SANDBOX_DIR_VARIABLE] = dirs.sandbox;
  if (folder !== undefined) {
    process.env[FOLDER_VARIABLE] = folder.root;
    process.env[HISTORY_VARIABLE] = folder.historyRoot;
    process.env[ORIGIN_VARIABLE] = computeAppOrigin(appPort);
  }
  const render = await loadRender(dirs.serverEntry);
  const clientFiles = listClientFiles(dirs.client);
  const started: Server[] = [];
  try {
    started.push(...(await startSandboxServer(appPort, undefined, dirs.sandbox)));
    const origin = computeRuntimeFilesOrigin(appPort);
    const {servers} = await startRuntimeFilesServer(appPort, origin, runtimeFiles, {root: dirs.runtimeFiles});
    started.push(...servers);
    const redirect = await startIpv6Redirect(appPort);
    if (redirect !== undefined) {
      started.push(redirect);
    }
    const app = createServer((request, response) => {
      void serveAppRequest(request, response, {appPort, clientFiles, render});
    });
    await listen(app, appPort, APP_HOSTNAME, 'the app');
    started.push(app);
  } catch (error) {
    await Promise.all(started.map(close));
    throw error;
  }
  return {url: `${computeAppOrigin(appPort)}/`, servers: started};
}

/**
 * Answers one request to the app, or a server error when that fails. A client that leaves mid-answer,
 * as the page's event stream does on every reload, is not a failure and is not logged.
 * @sideEffect Answers `response`.
 */
export async function serveAppRequest(
  request: IncomingMessage,
  response: ServerResponse,
  app: Parameters<typeof answerAppRequest>[2]
): Promise<void> {
  try {
    await answerAppRequest(request, response, app);
  } catch (error) {
    if (checkIsClientGone(error, response)) {
      return;
    }
    console.error(`Typerion couldn't answer ${request.method} ${request.url}:`, error);
    if (response.headersSent) {
      response.destroy();
      return;
    }
    response.writeHead(SERVER_ERROR).end();
  }
}

/**
 * A client file when one has the path, or else the server's render. A request under another name is
 * redirected or refused first, as in development.
 * @sideEffect Answers `response`, reading a file or rendering a page.
 */
async function answerAppRequest(
  request: IncomingMessage,
  response: ServerResponse,
  app: AppContent
): Promise<void> {
  if (answerOffAppRequest(request, response, app.appPort, undefined) === 'answered') {
    return;
  }
  const target = new URL(request.url ?? '/', computeAppOrigin(app.appPort));
  const filePath = app.clientFiles.get(target.pathname);
  if (filePath !== undefined && BODYLESS_METHODS.includes(request.method ?? 'GET')) {
    await sendClientFile(request, response, target.pathname, filePath);
    return;
  }
  await sendRendered(response, await app.render(await toRequest(request, target, response)));
}

/**
 * Every file of the client build by the path it's served at. Only a path the build wrote names a file,
 * so no request reaches outside it.
 * @sideEffect Reads the folder's tree.
 * @throws When the folder doesn't exist.
 */
function listClientFiles(clientDir: string): ClientFiles {
  const entries = readdirSync(clientDir, {recursive: true, withFileTypes: true});
  return new Map(
    entries
      .filter(entry => entry.isFile())
      .map(entry => {
        const filePath = join(entry.parentPath, entry.name);
        return [`/${relative(clientDir, filePath).split(sep).join('/')}`, filePath];
      })
  );
}

/**
 * @sideEffect Imports the server entry.
 * @throws When it has no `fetch` to render with.
 */
async function loadRender(serverEntry: string): Promise<RenderRequest> {
  const loaded = (await import(pathToFileURL(serverEntry).href)) as {
    readonly default?: {readonly fetch?: unknown};
  };
  const handler = loaded.default;
  if (typeof handler?.fetch !== 'function') {
    throw new Error(`The app's server at ${serverEntry} has no fetch handler. Build the app again.`);
  }
  return request => Promise.resolve((handler.fetch as RenderRequest)(request));
}

/** @sideEffect Reads the file and answers `response`. */
async function sendClientFile(
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  filePath: string
): Promise<void> {
  const content = await readFile(filePath);
  response.writeHead(200, {
    'Content-Type': CONTENT_TYPES[extname(filePath)] ?? UNKNOWN_CONTENT_TYPE,
    'Content-Length': String(content.byteLength),
    'Cache-Control': pathname.startsWith(HASHED_PREFIX) ? IMMUTABLE : REVALIDATE,
    'X-Content-Type-Options': 'nosniff'
  });
  response.end(request.method === 'HEAD' ? undefined : content);
}

/**
 * The server render's request, which ends once the reader goes away. A body, such as a server
 * function's arguments, is small, so it is read whole.
 * @sideEffect Reads the request's body.
 */
async function toRequest(request: IncomingMessage, target: URL, response: ServerResponse): Promise<Request> {
  const headers = new Headers();
  for (let index = 0; index < request.rawHeaders.length; index += 2) {
    headers.append(request.rawHeaders[index]!, request.rawHeaders[index + 1]!);
  }
  const aborting = new AbortController();
  response.once('close', () => aborting.abort());
  const method = request.method ?? 'GET';
  const body = BODYLESS_METHODS.includes(method) ? undefined : await buffer(request);
  return new Request(target, {method, headers, signal: aborting.signal, body});
}

/**
 * The local app issues no cookies, so each header has one value.
 * @sideEffect Answers `response` with the render's status, headers and streamed body.
 */
async function sendRendered(response: ServerResponse, rendered: Response): Promise<void> {
  response.writeHead(rendered.status, rendered.statusText, Object.fromEntries(rendered.headers));
  if (rendered.body === null) {
    response.end();
    return;
  }
  // The DOM's and Node's stream types describe the same stream apart.
  await pipeline(Readable.fromWeb(rendered.body as unknown as NodeReadableStream<Uint8Array>), response);
}

/** A stream that closed early because the client's connection ended, which leaves nothing to answer. */
function checkIsClientGone(error: unknown, response: ServerResponse): boolean {
  return (
    error instanceof Error &&
    (error as NodeJS.ErrnoException).code === 'ERR_STREAM_PREMATURE_CLOSE' &&
    response.destroyed
  );
}
