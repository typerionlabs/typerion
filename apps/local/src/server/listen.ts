import {createServer} from 'node:http';
import type {RequestListener, Server} from 'node:http';

/*
 * Constants.
 */

const IPV6_LOOPBACK = '::1';

/** What a machine with IPv6 turned off answers when asked to listen on `::1`. */
const NO_IPV6_CODES: readonly string[] = ['EADDRNOTAVAIL', 'EAFNOSUPPORT'];

/*
 * Helpers.
 */

/**
 * Starts `server` on `hostname:port`, or fails naming the port and how to pick another. A taken port
 * never moves silently, since a draft belongs to the origin, and the port is part of it.
 * @sideEffect Listens on `hostname:port`.
 */
export function listen(server: Server, port: number, hostname: string, purpose: string): Promise<void> {
  return new Promise((listening, failing) => {
    const onError = (error: NodeJS.ErrnoException): void => {
      failing(
        error.code === 'EADDRINUSE'
          ? new Error(
              `Port ${port} is taken, so Typerion can't serve ${purpose}. Pass --port to use another.`
            )
          : error
      );
    };
    server.once('error', onError);
    server.listen(port, hostname, () => {
      server.off('error', onError);
      listening();
    });
  });
}

/**
 * A server for `handler` on `[::1]:port`, since a browser may reach a loopback name there first, and
 * any other process listening there would take that traffic. A machine without IPv6 needs none.
 * @sideEffect Listens on `[::1]:port`.
 */
export async function listenIpv6(
  handler: RequestListener,
  port: number,
  purpose: string
): Promise<Server | undefined> {
  const server = createServer(handler);
  try {
    await listen(server, port, IPV6_LOOPBACK, purpose);
  } catch (error) {
    if (NO_IPV6_CODES.includes((error as NodeJS.ErrnoException).code ?? '')) {
      return undefined;
    }
    throw error;
  }
  return server;
}

/** @sideEffect Stops `server` and ends its open connections. */
export function close(server: Server): Promise<void> {
  return new Promise(closed => {
    server.close(() => closed());
    server.closeAllConnections();
  });
}
