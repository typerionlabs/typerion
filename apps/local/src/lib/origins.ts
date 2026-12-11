/*
 * The app and its sandboxes are two sites on this machine. The app is on `127.0.0.1`, and each
 * notebook's sandbox is on `<id>.localhost` at the next port, so browsers keep the frames apart from the
 * app, and each notebook keeps its own origin. On the tailnet, the app has one name with no subdomains,
 * so every notebook's sandbox is the next port on that name.
 */

/*
 * Constants.
 */

/** The one name the app serves under. Other loopback names redirect to it, so drafts stay in one origin. */
export const APP_HOSTNAME = '127.0.0.1';

const SANDBOX_HOST_SUFFIX = '.localhost';

/** The shared runtime files origin's name, when it is served beside the app. */
const RUNTIME_FILES_HOSTNAME = 'runtime.localhost';

const HTTP_PORT = 80;

/*
 * Helpers.
 */

/** A sandbox's port is the app's next, so the two are found together and never configured apart. */
export function computeSandboxPort(appPort: number): number {
  return appPort + 1;
}

/**
 * The origin a notebook's cells run on, for the app at `appUrl`: its own for each notebook on this
 * machine, and the tailnet name's next port, shared, on the tailnet.
 */
export function computeSandboxOrigin(notebookId: string, appUrl: URL): string {
  const sandboxPort = computeSandboxPort(readPort(appUrl));
  if (appUrl.hostname === APP_HOSTNAME) {
    return `http://${notebookId}${SANDBOX_HOST_SUFFIX}:${sandboxPort}`;
  }
  return `${appUrl.protocol}//${appUrl.hostname}:${sandboxPort}`;
}

/**
 * The shared runtime files origin beside the app at `appPort`, two ports on, after its sandboxes. It is
 * found from the app's port, as theirs is, so the port can move without a rebuild.
 */
export function computeRuntimeFilesOrigin(appPort: number): string {
  return `http://${RUNTIME_FILES_HOSTNAME}:${computeSandboxPort(appPort) + 1}`;
}

export function computeAppOrigin(appPort: number): string {
  return `http://${APP_HOSTNAME}:${appPort}`;
}

/** The port a URL names, with HTTP's own for one that names none. */
export function readPort(url: URL): number {
  return url.port === '' ? HTTP_PORT : Number(url.port);
}
