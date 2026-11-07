/*
 * Serves dev servers on this machine's tailnet, beside the loopback they listen on: finds Tailscale,
 * takes its certificate for this machine's name, and starts a proxy at each server's port on the
 * Tailscale addresses alone. Nothing here fails its caller: without a running, signed-in Tailscale, or
 * when the tailnet can't be served, the servers stay on this machine, as they'd be without it. Every
 * process, listener and line printed goes through the caller's `deps`.
 */

import type {TailnetChoice} from '#/tailnet/tailnetArgs.ts';
import type {startTailnetProxy} from '#/tailnet/tailnetProxy.ts';
import {
  computeLoopbackUrls,
  computeTailnetUrl,
  formatServerRows,
  TAILNET_URL_SETTING
} from '#/tailnet/tailnetSummary.ts';
import type {TailnetServer} from '#/tailnet/tailnetSummary.ts';
import {fetchTailnetCredentials, findTailnet} from '#/tailnet/tailscale.ts';
import type {CliRun, Tailnet, TlsCredentials} from '#/tailnet/tailscale.ts';

/*
 * Types.
 */

/** How the tailnet is served: the Tailscale CLI, the proxy, and where a note is printed. */
export type ServingDeps = {
  readonly run: CliRun;
  readonly startProxy: typeof startTailnetProxy;
  readonly print: (line: string) => void;
};

/** How a server is waited for: whether it answers a URL, a pause between asks, and where to print. */
export type AnnouncingDeps = {
  readonly checkIsAnswering: (url: string) => Promise<boolean>;
  readonly pause: () => Promise<void>;
  readonly print: (line: string) => void;
};

/** The tailnet a dev command serves: the servers' environment, its addresses, and how to stop it. */
export type ServedTailnet = {
  /** The tailnet's base URL, such as `https://mac.tail1234.ts.net`, which each server's port follows. */
  readonly url: string;
  /** Names the tailnet for the servers, which answer under its name alone beside the loopback's. */
  readonly env: Readonly<Record<string, string>>;
  /** One line for each shown server, its loopback and tailnet addresses side by side. */
  readonly rows: string;
  /** Each shown server's address on the loopback, which answers once the server is up. */
  readonly loopbackUrls: readonly string[];
  readonly stop: () => Promise<void>;
};

/*
 * Constants.
 */

const DIM = '\u001B[2m';

const RESET = '\u001B[0m';

const NO_CLI_NOTE =
  'No Tailscale CLI answered, so this machine alone is served. Install Tailscale, or put `tailscale` on the PATH.';

const CERTS_OFF_NOTE =
  'The tailnet has HTTPS certificates off, so it gets plain HTTP, which phones treat as insecure. Turn them on in the Tailscale admin console, under DNS.';

/*
 * Helpers.
 */

/**
 * The tailnet served for `servers`, over HTTPS with Tailscale's certificate, or plain HTTP while there's
 * none, or `undefined` when it isn't served or `choice` keeps the servers on the loopback.
 * @sideEffect Runs the Tailscale CLI and starts proxies, through `deps`, and prints why the tailnet
 * isn't served, or isn't secure.
 */
export async function serveTailnet(
  servers: readonly TailnetServer[],
  choice: TailnetChoice,
  deps: ServingDeps
): Promise<ServedTailnet | undefined> {
  if (choice === 'loopback') {
    return undefined;
  }
  const lookup = await findTailnet(deps.run);
  if (lookup.kind === 'absent') {
    deps.print(dim(NO_CLI_NOTE));
    return undefined;
  }
  if (lookup.kind === 'down') {
    deps.print(dim(`Tailscale is ${lookup.why}, so this machine alone is served.`));
    return undefined;
  }
  const {tailnet} = lookup;
  if (tailnet.certs === 'off') {
    deps.print(dim(CERTS_OFF_NOTE));
    return startProxies(tailnet, servers, undefined, deps);
  }
  deps.print(dim(`Getting Tailscale's certificate for ${tailnet.hostname}…`));
  const credentials = await fetchTailnetCredentials(tailnet, deps.run);
  if (credentials === undefined) {
    deps.print(
      dim(
        `Tailscale gave no certificate for ${tailnet.hostname}, so the tailnet gets plain HTTP, which phones treat as insecure. \`${tailnet.cli} cert ${tailnet.hostname}\` says why.`
      )
    );
  }
  return startProxies(tailnet, servers, credentials, deps);
}

/**
 * The servers' environment: `env`, with the tailnet's name when one is served, and without any name
 * `env` brought along otherwise, so a server never answers under a tailnet nobody serves.
 */
export function computeServerEnv(
  env: Readonly<Record<string, string | undefined>>,
  served: ServedTailnet | undefined
): Record<string, string | undefined> {
  const {[TAILNET_URL_SETTING]: _inherited, ...rest} = env;
  if (served === undefined) {
    return rest;
  }
  return {...rest, ...served.env};
}

/**
 * Prints the servers' addresses once each shown one answers, so they follow the servers' own start-up
 * output rather than scroll away under it. Nothing is printed once `exited` settles.
 * @sideEffect Asks the servers, and prints, through `deps`.
 */
export async function announceTailnet(
  served: ServedTailnet,
  exited: Promise<unknown>,
  deps: AnnouncingDeps
): Promise<void> {
  if ((await waitForServers(served.loopbackUrls, exited, deps)) === 'answering') {
    deps.print(`\nAlso on the tailnet:\n${served.rows}\n`);
  }
}

/**
 * Waits until every one of `urls` answers, or `exited` settles first, and says which came.
 * @sideEffect Asks the servers, through `deps`.
 */
export async function waitForServers(
  urls: readonly string[],
  exited: Promise<unknown>,
  deps: Pick<AnnouncingDeps, 'checkIsAnswering' | 'pause'>
): Promise<'answering' | 'exited'> {
  const state = {hasExited: false};
  void exited.finally(() => {
    state.hasExited = true;
  });
  for (const url of urls) {
    while (!state.hasExited && !(await deps.checkIsAnswering(url))) {
      await deps.pause();
    }
  }
  return state.hasExited ? 'exited' : 'answering';
}

/**
 * A proxy for each server, or `undefined` when one can't listen, once those started are stopped.
 * @sideEffect Starts proxies, through `deps`, and prints why when one can't listen.
 */
async function startProxies(
  tailnet: Tailnet,
  servers: readonly TailnetServer[],
  credentials: TlsCredentials | undefined,
  deps: ServingDeps
): Promise<ServedTailnet | undefined> {
  const stops: (() => Promise<void>)[] = [];
  const stop = async (): Promise<void> => {
    await Promise.all(stops.map(stopProxy => stopProxy()));
  };
  for (const server of servers) {
    try {
      const proxy = {addresses: tailnet.addresses, port: server.port, credentials, report: deps.print};
      stops.push(await deps.startProxy(proxy));
    } catch (error) {
      await stop();
      deps.print(
        dim(`The tailnet can't be served at port ${server.port}, so this machine alone is: ${String(error)}`)
      );
      return undefined;
    }
  }
  const scheme = credentials === undefined ? 'http' : 'https';
  const tailnetUrl = computeTailnetUrl(tailnet.hostname, scheme);
  return {
    url: tailnetUrl,
    env: {[TAILNET_URL_SETTING]: tailnetUrl},
    rows: formatServerRows(servers, tailnetUrl),
    loopbackUrls: computeLoopbackUrls(servers),
    stop
  };
}

function dim(line: string): string {
  return `${DIM}${line}${RESET}`;
}
