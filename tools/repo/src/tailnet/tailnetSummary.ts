/*
 * What a dev command prints and passes on once it serves the tailnet: each server's addresses, and the
 * tailnet's URL for the servers to answer under.
 */

import {LOOPBACK_ADDRESS} from '#/tailnet/tailnetProxy.ts';

/*
 * Types.
 */

/**
 * A dev server on the loopback that the tailnet reaches at the same port. A `shown` one is printed with
 * its label, at its path. The rest, such as a sandbox only its app frames, are reached but not printed.
 */
export type TailnetServer = {
  readonly port: number;
  readonly shown?: {readonly label: string; readonly path: string};
};

/*
 * Constants.
 */

/** Names the tailnet's base URL, such as `https://mac.tail1234.ts.net`, for the servers to answer under. */
export const TAILNET_URL_SETTING = 'TYPERION_TAILNET_URL';

const SEPARATOR = '  ·  ';

/*
 * Helpers.
 */

/** The tailnet's base URL: its name, by the scheme the proxy speaks. */
export function computeTailnetUrl(hostname: string, scheme: 'https' | 'http'): string {
  return `${scheme}://${hostname}`;
}

/** One line for each shown server: its address on this machine, then on the tailnet. */
export function formatServerRows(servers: readonly TailnetServer[], tailnetUrl: string): string {
  const shown = listShown(servers);
  const labelWidth = Math.max(0, ...shown.map(server => server.label.length));
  return shown
    .map(server => {
      const local = `http://${LOOPBACK_ADDRESS}:${server.port}${server.path}`;
      const tailnet = `${tailnetUrl}:${server.port}${server.path}`;
      return `  ${server.label.padEnd(labelWidth)}  ${local}${SEPARATOR}${tailnet}`;
    })
    .join('\n');
}

/** Each shown server's address on this machine. */
export function computeLoopbackUrls(servers: readonly TailnetServer[]): readonly string[] {
  return listShown(servers).map(server => `http://${LOOPBACK_ADDRESS}:${server.port}${server.path}`);
}

function listShown(
  servers: readonly TailnetServer[]
): readonly {readonly label: string; readonly path: string; readonly port: number}[] {
  return servers.flatMap(server =>
    server.shown === undefined ? [] : [{...server.shown, port: server.port}]
  );
}
