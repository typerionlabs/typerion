/*
 * Where the runtime files spec's own server serves the shared runtime files origin: the port after the
 * app's sandboxes, under `localhost`, which the local app serves itself.
 */

import {readE2ePort} from '@typerionlabs/config/testPorts';

/*
 * Constants.
 */

/** The app takes the e2e port and its sandboxes the next, so the runtime files take the one after. */
const RUNTIME_FILES_PORT_OFFSET = 2;

const MAX_TCP_PORT = 65_535;

const RUNTIME_FILES_PORT = readE2ePort(process.env) + RUNTIME_FILES_PORT_OFFSET;

if (RUNTIME_FILES_PORT > MAX_TCP_PORT) {
  throw new Error(
    `\`TYPERION_E2E_PORT\` leaves no port for the runtime files. Use one below ${MAX_TCP_PORT - 1}.`
  );
}

export const RUNTIME_FILES_HOST = `runtime.localhost:${RUNTIME_FILES_PORT}`;

export const RUNTIME_FILES_ORIGIN = `http://${RUNTIME_FILES_HOST}`;
