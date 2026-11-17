/*
 * Where the runtime files spec's servers listen: the shared runtime files origin at the port after the
 * app's sandboxes, under `localhost`, which the local app serves itself, and a second app with the
 * origin unset three ports above the first, with its sandboxes on the next.
 */

import {readE2ePort} from '@typerionlabs/config/testPorts';

/*
 * Constants.
 */

/** The app takes the e2e port and its sandboxes the next, so the runtime files take the one after. */
const RUNTIME_FILES_PORT_OFFSET = 2;

const UNSET_APP_PORT_OFFSET = 3;

/** The unset app's sandboxes take the port after it. */
const LAST_PORT_OFFSET = UNSET_APP_PORT_OFFSET + 1;

const MAX_TCP_PORT = 65_535;

const E2E_PORT = readE2ePort(process.env);

const RUNTIME_FILES_PORT = E2E_PORT + RUNTIME_FILES_PORT_OFFSET;

export const UNSET_APP_PORT = E2E_PORT + UNSET_APP_PORT_OFFSET;

/** The app with no runtime files origin, as every notebook runs today without one. */
export const UNSET_APP_URL = `http://127.0.0.1:${UNSET_APP_PORT}`;

if (E2E_PORT + LAST_PORT_OFFSET > MAX_TCP_PORT) {
  throw new Error(
    `\`TYPERION_E2E_PORT\` leaves no port for the runtime files. Use one below ${MAX_TCP_PORT - LAST_PORT_OFFSET}.`
  );
}

export const RUNTIME_FILES_HOST = `runtime.localhost:${RUNTIME_FILES_PORT}`;

export const RUNTIME_FILES_ORIGIN = `http://${RUNTIME_FILES_HOST}`;
