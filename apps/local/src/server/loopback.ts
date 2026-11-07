/*
 * The app answers under `127.0.0.1`, and under this machine's tailnet name when the dev script serves
 * the tailnet. Browser storage is kept per origin, so `localhost` and `[::1]` redirect to `127.0.0.1`,
 * where the drafts are, and any other name is refused, so a page elsewhere can't reach the app through
 * a name it points at this machine.
 */

import type {IncomingMessage, Server, ServerResponse} from 'node:http';

import {APP_HOSTNAME, readPort} from '#/lib/origins.ts';
import {listenIpv6} from '#/server/listen.ts';

/*
 * Constants.
 */

const REDIRECTED_HOSTNAMES: readonly string[] = ['localhost', '[::1]'];

const FOUND = 302;

const BAD_REQUEST = 400;

const MISDIRECTED = 421;

/*
 * Helpers.
 */

/**
 * Whether the app serves a request sent with `host` for `target`, sends it to its own name, or refuses
 * it. A target that isn't a path, such as a whole URL, is malformed. `tailnetHostname` is the one more
 * name served, and a tailnet address is refused, since it has no certificate of its own.
 */
export function routeAppRequest(
  host: string | undefined,
  target: string,
  appPort: number,
  tailnetHostname: string | undefined
) {
  if (!target.startsWith('/')) {
    return {kind: 'malformed'} as const;
  }
  const url = URL.parse(`http://${host ?? ''}`);
  if (url === null || readPort(url) !== appPort) {
    return {kind: 'refuse'} as const;
  }
  if (url.hostname === APP_HOSTNAME || url.hostname === tailnetHostname) {
    return {kind: 'serve'} as const;
  }
  if (REDIRECTED_HOSTNAMES.includes(url.hostname)) {
    return {kind: 'redirect', location: `http://${APP_HOSTNAME}:${appPort}${target}`} as const;
  }
  return {kind: 'refuse'} as const;
}

/**
 * Answers a request the app doesn't serve, and says whether it did.
 * @sideEffect Answers `response` unless the app serves the request.
 */
export function answerOffAppRequest(
  request: IncomingMessage,
  response: ServerResponse,
  appPort: number,
  tailnetHostname: string | undefined
): 'answered' | 'serve' {
  const route = routeAppRequest(request.headers.host, request.url ?? '/', appPort, tailnetHostname);
  if (route.kind === 'serve') {
    return 'serve';
  }
  if (route.kind === 'redirect') {
    response.writeHead(FOUND, {Location: route.location}).end();
  } else if (route.kind === 'malformed') {
    response.writeHead(BAD_REQUEST).end();
  } else {
    response.writeHead(MISDIRECTED).end(`Typerion answers at http://${APP_HOSTNAME}:${appPort}.`);
  }
  return 'answered';
}

/**
 * The app's port on `[::1]`, which sends every request to the app. A machine without IPv6 gets
 * `undefined`. The tailnet's proxy reaches the app on `127.0.0.1`, so its name is refused here.
 * @sideEffect Listens on `[::1]:appPort`.
 */
export function startIpv6Redirect(appPort: number): Promise<Server | undefined> {
  return listenIpv6(
    (request, response) => void answerOffAppRequest(request, response, appPort, undefined),
    appPort,
    'the app under localhost'
  );
}
