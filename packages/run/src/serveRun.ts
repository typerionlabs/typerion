/*
 * The two origins a run needs, as an app has them: the host page on `localhost`, and Typerion's sandbox
 * pages on `127.0.0.1`. The two are different hosts, so the notebook's code never shares the host's
 * origin or its cookies. Both listen on `127.0.0.1` only, at ports of their own, for this run.
 */

import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import type {IncomingMessage, Server, ServerResponse} from 'node:http';
import {join} from 'node:path';

import {
  computeSandboxPolicy,
  CONFIGURED_PAGE_PATHS,
  fillSandboxConfig,
  readSandboxFile
} from '@typerionlabs/runtime/pages';
import type {SandboxConfig} from '@typerionlabs/runtime/pages';

/*
 * Types.
 */

export type RunServers = {
  readonly hostOrigin: string;
  readonly sandboxOrigin: string;
  /** @sideEffect Stops both servers. */
  readonly close: () => Promise<void>;
};

type ServedFile = {readonly content: Buffer | string; readonly contentType: string};

type Origins = {readonly host: string; readonly sandbox: string; readonly config: SandboxConfig};

/*
 * Constants.
 */

const LOOPBACK = '127.0.0.1';

/** The host page's name, which differs from the sandbox's address so the two are different hosts. */
const HOST_NAME = 'localhost';

/** The host page's own files, the only ones its server answers. */
const HOST_FILES = [
  {path: '/host.html', contentType: 'text/html; charset=utf-8'},
  {path: '/host.js', contentType: 'text/javascript; charset=utf-8'}
] as const;

const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;

/** A request that came before both servers listened, which only another local process could send. */
const HTTP_UNAVAILABLE = 503;

/** A request that names another host, as a DNS rebinding page would, which no server here answers. */
const HTTP_MISDIRECTED = 421;

/*
 * Helpers.
 */

/**
 * Serves the host page from `hostDir` and the sandbox build at `sandboxDir`, each on its own loopback
 * port. The sandbox's configured pages name the host page's origin as the one app that may frame them.
 * @sideEffect Listens on two loopback ports until `close`.
 * @throws When the host page or the sandbox's pages aren't built.
 */
export async function serveRun(hostDir: string, sandboxDir: string): Promise<RunServers> {
  const hostFiles = readHostFiles(hostDir);
  const late: {origins?: Origins; filled?: ReadonlyMap<string, ServedFile>} = {};
  const host = await listen(
    createServer((request, response) => {
      if (late.origins === undefined) {
        response.writeHead(HTTP_UNAVAILABLE).end();
        return;
      }
      serveHost(request, response, late.origins, hostFiles);
    })
  );
  const sandbox = await listen(
    createServer((request, response) => {
      if (late.origins === undefined || late.filled === undefined) {
        response.writeHead(HTTP_UNAVAILABLE).end();
        return;
      }
      serveSandbox(request, response, {origins: late.origins, filled: late.filled, sandboxDir});
    })
  );
  const hostOrigin = `http://${HOST_NAME}:${readPort(host)}`;
  const config: SandboxConfig = {appOrigins: [hostOrigin]};
  late.origins = {host: hostOrigin, sandbox: `http://${LOOPBACK}:${readPort(sandbox)}`, config};
  try {
    late.filled = fillConfiguredPages(config, sandboxDir);
  } catch (error) {
    await Promise.all([closeServer(host), closeServer(sandbox)]);
    throw error;
  }
  return {
    hostOrigin: late.origins.host,
    sandboxOrigin: late.origins.sandbox,
    close: async () => {
      await Promise.all([closeServer(host), closeServer(sandbox)]);
    }
  };
}

function readHostFiles(hostDir: string): ReadonlyMap<string, ServedFile> {
  return new Map(
    HOST_FILES.map(({path, contentType}) => {
      try {
        return [path, {content: readFileSync(join(hostDir, path)), contentType}];
      } catch {
        throw new Error(
          `The run's host page isn't built at ${hostDir}. Run \`bun run build\` in packages/run.`
        );
      }
    })
  );
}

/** @throws When the runtime's pages aren't built at `sandboxDir`. */
function fillConfiguredPages(config: SandboxConfig, sandboxDir: string): ReadonlyMap<string, ServedFile> {
  return new Map(
    CONFIGURED_PAGE_PATHS.map(pagePath => {
      const page = readSandboxFile(pagePath, sandboxDir);
      if (page === undefined) {
        throw new Error(`The sandbox pages aren't built at ${sandboxDir}.`);
      }
      return [
        pagePath,
        {content: fillSandboxConfig(page.content.toString('utf8'), config), contentType: page.contentType}
      ];
    })
  );
}

/** @sideEffect Answers the request. */
function serveHost(
  request: IncomingMessage,
  response: ServerResponse,
  origins: Origins,
  files: ReadonlyMap<string, ServedFile>
): void {
  const read = readRequestPath(request, origins.host);
  if ('status' in read) {
    response.writeHead(read.status).end();
    return;
  }
  const {pathname} = read;
  const file = files.get(pathname);
  if (file === undefined) {
    response.writeHead(HTTP_NOT_FOUND).end();
    return;
  }
  response.setHeader('Content-Type', file.contentType);
  response.setHeader(
    'Content-Security-Policy',
    `default-src 'none'; script-src 'self'; frame-src ${origins.sandbox}`
  );
  response.end(file.content);
}

/** @sideEffect Answers the request. */
function serveSandbox(
  request: IncomingMessage,
  response: ServerResponse,
  options: {
    readonly origins: Origins;
    readonly filled: ReadonlyMap<string, ServedFile>;
    readonly sandboxDir: string;
  }
): void {
  const read = readRequestPath(request, options.origins.sandbox);
  if ('status' in read) {
    response.writeHead(read.status).end();
    return;
  }
  const {pathname} = read;
  const file = options.filled.get(pathname) ?? readSandboxFile(pathname, options.sandboxDir);
  if (file === undefined) {
    response.writeHead(HTTP_NOT_FOUND).end();
    return;
  }
  response.setHeader('Content-Type', file.contentType);
  response.setHeader('Content-Security-Policy', computeSandboxPolicy(pathname, options.origins.config));
  response.end(file.content);
}

/** The request's path, or the status that refuses it: another `Host` than `origin`, or no URL. */
function readRequestPath(
  request: IncomingMessage,
  origin: string
): {readonly pathname: string} | {readonly status: number} {
  if (`http://${request.headers.host ?? ''}` !== origin) {
    return {status: HTTP_MISDIRECTED};
  }
  const target = request.url ?? '/';
  if (!URL.canParse(target, origin)) {
    return {status: HTTP_BAD_REQUEST};
  }
  return {pathname: new URL(target, origin).pathname};
}

/** @sideEffect Listens on a free loopback port. */
async function listen(server: Server): Promise<Server> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, LOOPBACK, resolve);
  });
  return server;
}

function readPort(server: Server): number {
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('A run server has no port.');
  }
  return address.port;
}

/** @sideEffect Stops `server`. */
async function closeServer(server: Server): Promise<void> {
  await new Promise<void>(resolve => {
    server.close(() => resolve());
    // A browser keeps its connections open, which would hold the close forever.
    server.closeAllConnections();
  });
}
