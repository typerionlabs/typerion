/*
 * The app and its sandboxes are two sites on this machine. The app is on `127.0.0.1`, and each
 * notebook's sandbox is on `<id>.localhost` at the next port, so browsers keep the frames apart from the
 * app, and each notebook keeps its own origin.
 */

/*
 * Constants.
 */

/** The one name the app serves under. Other loopback names redirect to it, so drafts stay in one origin. */
export const APP_HOSTNAME = '127.0.0.1';

const SANDBOX_HOST_SUFFIX = '.localhost';

const HTTP_PORT = 80;

/*
 * Helpers.
 */

/** A sandbox's port is the app's next, so the two are found together and never configured apart. */
export function computeSandboxPort(appPort: number): number {
  return appPort + 1;
}

/** The origin a notebook's cells run on, its own for each notebook. */
export function computeSandboxOrigin(notebookId: string, appPort: number): string {
  return `http://${notebookId}${SANDBOX_HOST_SUFFIX}:${computeSandboxPort(appPort)}`;
}

export function computeAppOrigin(appPort: number): string {
  return `http://${APP_HOSTNAME}:${appPort}`;
}

/** The port a URL names, with HTTP's own for one that names none. */
export function readPort(url: URL): number {
  return url.port === '' ? HTTP_PORT : Number(url.port);
}
