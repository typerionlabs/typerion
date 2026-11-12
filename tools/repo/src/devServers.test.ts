import {readFileSync} from 'node:fs';

import {expect, test} from 'vitest';

import {DEV_PREPARATION, DEV_SERVERS} from '#/devServers.ts';

/*
 * Constants.
 */

const LOCAL_VITE_CONFIG = new URL('../../../apps/local/vite.config.ts', import.meta.url);

/** The app's port as its config sets it, such as `const DEV_PORT = 5380;`. */
const DEV_PORT_LINE = /^const DEV_PORT = (\d+);$/m;

/*
 * Tests.
 */

test("the tailnet proxies the local app's own dev port, and its sandboxes' next one", () => {
  const appPort = Number(DEV_PORT_LINE.exec(readFileSync(LOCAL_VITE_CONFIG, 'utf8'))?.[1]);
  expect(DEV_SERVERS.map(server => server.port)).toEqual([appPort, appPort + 1]);
});

test("dev builds the runtime's sandbox pages before its servers, which start without dependency order", () => {
  expect(DEV_PREPARATION).toContainEqual(['vp', 'run', '--filter', '@typerionlabs/runtime', 'build']);
});
