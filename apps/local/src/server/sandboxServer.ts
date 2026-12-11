/*
 * The sandbox server: the runtime's built pages, on `<id>.localhost` at the app's next port, and on the
 * tailnet's name there when the dev script serves the tailnet. Each configured page's tag names the app
 * on the same network as the one parent it takes, and every response says so to the browser too, so no
 * other site frames a sandbox or drives its code.
 */

import {createServer} from 'node:http';
import type {IncomingMessage, Server, ServerResponse} from 'node:http';

import {computeTailnetOrigin} from '@typerionlabs/config/tailnet';
import type {Tailnet} from '@typerionlabs/config/tailnet';
import {
  CONFIGURED_PAGE_PATHS,
  computeSandboxPolicy,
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

/** Where a request reached the sandboxes: this machine's `localhost` names, or the tailnet's. */
export type SandboxNetwork = 'loopback' | 'tailnet';

/** The app a network's sandbox pages take as their parent, and those pages filled to say so. */
type SandboxSite = {
  readonly config: SandboxConfig;
  readonly filledPages: ReadonlyMap<string, SandboxFile>;
};

/*
 * Constants.
 */

/** A sandbox's host name: one notebook's label under `localhost`. */
const SANDBOX_HOSTNAME = /^[a-z0-9-]+\.localhost$/;

const NOT_FOUND = 404;

const MISDIRECTED = 421;

const PURPOSE = 'its sandboxes';

/*
 * Helpers.
 */

/**
 * Serves the sandboxes of the app at `appPort`, on its next port, under each loopback address. The
 * tailnet's proxy reaches them on `127.0.0.1`. `root` is where the runtime's pages are built.
 * @sideEffect Listens on `127.0.0.1` and `[::1]` at the sandbox port.
 * @throws When the runtime's pages aren't built, or the port is taken.
 */
export async function startSandboxServer(
  appPort: number,
  tailnet: Tailnet | undefined,
  root: string = SANDBOX_DIR
): Promise<readonly Server[]> {
  const sandboxPort = computeSandboxPort(appPort);
  const sites = new Map<SandboxNetwork, SandboxSite>([
    ['loopback', createSite(computeAppOrigin(appPort), root)]
  ]);
  if (tailnet !== undefined) {
    sites.set('tailnet', createSite(computeTailnetOrigin(tailnet, appPort), root));
  }
  const options = {sandboxPort, tailnetHostname: tailnet?.hostname, sites, root};
  const handler = (request: IncomingMessage, response: ServerResponse): void =>
    serveSandboxRequest(request, response, options);
  const server = createServer(handler);
  await listen(server, sandboxPort, APP_HOSTNAME, PURPOSE);
  const ipv6 = await listenIpv6(handler, sandboxPort, PURPOSE);
  return ipv6 === undefined ? [server] : [server, ipv6];
}

/**
 * The network a request reached a sandbox on and the path it asks for, or `undefined` for one sent to
 * any other host. A page under the app's own loopback name would share its site, so on this machine
 * only a notebook's own name is served. The tailnet has one name, `tailnetHostname`, so its sandboxes
 * share it.
 */
export function readSandboxRequest(
  host: string | undefined,
  requestPath: string,
  sandboxPort: number,
  tailnetHostname: string | undefined
): {readonly network: SandboxNetwork; readonly pathname: string} | undefined {
  const url = URL.parse(`http://${host ?? ''}`);
  if (url === null || url.port !== String(sandboxPort)) {
    return undefined;
  }
  const network = readNetwork(url.hostname, tailnetHostname);
  const pathname = URL.parse(requestPath, url.origin)?.pathname;
  if (network === undefined || pathname === undefined) {
    return undefined;
  }
  return {network, pathname};
}

/**
 * The site whose pages take `appOrigin` as their one parent.
 * @throws When the runtime's pages aren't built.
 */
function createSite(appOrigin: string, root: string): SandboxSite {
  const config: SandboxConfig = {appOrigins: [appOrigin]};
  return {config, filledPages: fillConfiguredPages(config, root)};
}

function readNetwork(hostname: string, tailnetHostname: string | undefined): SandboxNetwork | undefined {
  if (SANDBOX_HOSTNAME.test(hostname)) {
    return 'loopback';
  }
  return hostname === tailnetHostname ? 'tailnet' : undefined;
}

/**
 * Each configured page with its tag filled, once, so a page that can't be filled fails the start.
 * @throws When the runtime's pages aren't built.
 */
function fillConfiguredPages(config: SandboxConfig, root: string): ReadonlyMap<string, SandboxFile> {
  return new Map(
    CONFIGURED_PAGE_PATHS.map(pagePath => {
      const page = readSandboxFile(pagePath, root);
      if (page === undefined) {
        throw new Error(
          `The sandbox pages aren't built at ${root}. Run \`bun run --filter @typerionlabs/runtime build\`.`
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
    readonly tailnetHostname: string | undefined;
    readonly sites: ReadonlyMap<SandboxNetwork, SandboxSite>;
    readonly root: string;
  }
): void {
  response.setHeader('Origin-Agent-Cluster', '?1');
  const sandboxRequest = readSandboxRequest(
    request.headers.host,
    request.url ?? '/',
    options.sandboxPort,
    options.tailnetHostname
  );
  const site = sandboxRequest === undefined ? undefined : options.sites.get(sandboxRequest.network);
  if (sandboxRequest === undefined || site === undefined) {
    response.writeHead(MISDIRECTED).end();
    return;
  }
  const {pathname} = sandboxRequest;
  const file = site.filledPages.get(pathname) ?? readSandboxFile(pathname, options.root);
  if (file === undefined) {
    response.writeHead(NOT_FOUND).end();
    return;
  }
  response.setHeader('Content-Type', file.contentType);
  response.setHeader('Content-Security-Policy', computeSandboxPolicy(pathname, site.config));
  response.end(file.content);
}
