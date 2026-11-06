/*
 * The sandbox server: the runtime's built pages, on `<id>.localhost` at the app's next port. Each
 * configured page's tag names the app as the one parent it takes, and every response says so to the
 * browser too, so no other site frames a sandbox or drives its code.
 */

import {createServer} from 'node:http';
import type {IncomingMessage, Server, ServerResponse} from 'node:http';

import {
  CONFIGURED_PAGE_PATHS,
  computeFrameAncestors,
  fillSandboxConfig,
  readSandboxFile,
  SANDBOX_DIR
} from '@typerionlabs/runtime/pages';
import type {SandboxConfig} from '@typerionlabs/runtime/pages';

import {APP_HOSTNAME, computeAppOrigin, computeSandboxPort} from '#/lib/origins.ts';
import {listen, listenIpv6} from '#/server/listen.ts';

/*
 * Types.
 */

type SandboxFile = {readonly content: Buffer | string; readonly contentType: string};

/*
 * Constants.
 */

/**
 * Scripts from the sandbox origin, a cell's own blob modules and code it builds at run time, and no
 * inline script, which the pages never need.
 */
const SCRIPT_POLICY = "script-src 'self' blob: 'unsafe-eval'";

/** A sandbox's host name: one notebook's label under `localhost`. */
const SANDBOX_HOSTNAME = /^[a-z0-9-]+\.localhost$/;

const NOT_FOUND = 404;

const MISDIRECTED = 421;

const PURPOSE = 'its sandboxes';

/*
 * Helpers.
 */

/**
 * Serves the sandboxes of the app at `appPort`, on its next port, under each loopback address.
 * @sideEffect Listens on `127.0.0.1` and `[::1]` at the sandbox port.
 * @throws When the runtime's pages aren't built, or the port is taken.
 */
export async function startSandboxServer(appPort: number): Promise<readonly Server[]> {
  const sandboxPort = computeSandboxPort(appPort);
  const config: SandboxConfig = {appOrigins: [computeAppOrigin(appPort)]};
  const options = {
    sandboxPort,
    policy: `${computeFrameAncestors(config)}; ${SCRIPT_POLICY}`,
    filledPages: fillConfiguredPages(config)
  };
  const handler = (request: IncomingMessage, response: ServerResponse): void =>
    serveSandboxRequest(request, response, options);
  const server = createServer(handler);
  await listen(server, sandboxPort, APP_HOSTNAME, PURPOSE);
  const ipv6 = await listenIpv6(handler, sandboxPort, PURPOSE);
  return ipv6 === undefined ? [server] : [server, ipv6];
}

/**
 * The path a request asks a sandbox for, or `undefined` for one sent to any other host. A page under the
 * app's own name would share its site, so only a notebook's own name is served.
 */
export function readSandboxPath(
  host: string | undefined,
  requestPath: string,
  sandboxPort: number
): string | undefined {
  const url = URL.parse(`http://${host ?? ''}`);
  const isSandboxHost =
    url !== null && url.port === String(sandboxPort) && SANDBOX_HOSTNAME.test(url.hostname);
  return isSandboxHost ? URL.parse(requestPath, url.origin)?.pathname : undefined;
}

/**
 * Each configured page with its tag filled, once, so a page that can't be filled fails the start.
 * @throws When the runtime's pages aren't built.
 */
function fillConfiguredPages(config: SandboxConfig): ReadonlyMap<string, SandboxFile> {
  return new Map(
    CONFIGURED_PAGE_PATHS.map(pagePath => {
      const page = readSandboxFile(pagePath);
      if (page === undefined) {
        throw new Error(
          `The sandbox pages aren't built at ${SANDBOX_DIR}. Run \`bun run --filter @typerionlabs/runtime build\`.`
        );
      }
      const content = fillSandboxConfig(page.content.toString('utf8'), config);
      return [pagePath, {content, contentType: page.contentType}];
    })
  );
}

/** @sideEffect Answers the request. */
function serveSandboxRequest(
  request: IncomingMessage,
  response: ServerResponse,
  options: {
    readonly sandboxPort: number;
    readonly policy: string;
    readonly filledPages: ReadonlyMap<string, SandboxFile>;
  }
): void {
  const pathname = readSandboxPath(request.headers.host, request.url ?? '/', options.sandboxPort);
  if (pathname === undefined) {
    response.writeHead(MISDIRECTED).end();
    return;
  }
  const file = options.filledPages.get(pathname) ?? readSandboxFile(pathname);
  if (file === undefined) {
    response.writeHead(NOT_FOUND).end();
    return;
  }
  response.setHeader('Content-Type', file.contentType);
  response.setHeader('Content-Security-Policy', options.policy);
  response.end(file.content);
}
