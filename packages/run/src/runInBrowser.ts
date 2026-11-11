/*
 * Runs a prepared notebook in headless Chromium and reads back what each cell did. It uses an installed
 * Chrome when there is one, and otherwise Playwright's headless shell when it's been downloaded. A
 * persistent profile keeps Pyodide, webR and npm packages in the browser's cache from one run to the
 * next.
 */

import {isIP} from 'node:net';

import {chromium, errors} from 'playwright-core';
import type {BrowserContext, Page} from 'playwright-core';

import type {PageRun, RunEvent, RunWindow} from '#/runEvents.ts';

/*
 * Types.
 */

export type BrowserRun = {readonly events: readonly RunEvent[]; readonly isTimedOut: boolean};

/*
 * Constants.
 */

/** Tall, so every frame sits on screen, where the browser keeps drawing it. */
const VIEWPORT = {width: 1200, height: 6000};

/** Playwright's words for a browser it hasn't downloaded, or a Chrome channel that isn't installed. */
const MISSING_BROWSER = /Executable doesn't exist|is not found at|Chromium distribution .* is not found/i;

/** Service workers' requests would skip the context's routes, and no notebook needs one. */
const LAUNCH_OPTIONS = {headless: true, serviceWorkers: 'block'} as const;

/** The command that downloads the browser this falls back to. */
const INSTALL_COMMAND = 'npx playwright-core install chromium-headless-shell';

/** Names that always mean this machine. */
const LOOPBACK_NAME = /^(localhost|.+\.localhost)$/i;

/**
 * Addresses on this machine or its local network, as dotted IPv4 prefixes: `0/8`, `10/8`, `127/8`,
 * `169.254/16`, `172.16/12`, `192.168/16`, and the shared `100.64/10` that tailnets assign from.
 */
const PRIVATE_IPV4 =
  /^(0|10|127)\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^192\.168\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./;

/** IPv6 loopback, unspecified, unique-local and link-local addresses, and IPv4 mapped into IPv6. */
const PRIVATE_IPV6 = /^(::1?|f[cd][0-9a-f]{2}:.*|fe[89ab][0-9a-f]:.*|::ffff:.*)$/i;

/*
 * Helpers.
 */

/** The error a run without any browser to drive ends in, which names how to get one. */
class MissingBrowserError extends Error {
  constructor() {
    super(`No Chrome or Chromium found. Install Chrome, or run: ${INSTALL_COMMAND}`);
    this.name = 'MissingBrowserError';
  }
}

/**
 * Opens the host page at `hostUrl`, runs `run` in it, and reads every event the page kept by the time
 * the run ends or `timeoutMs` passes. Notebook code reaches the web as in the app, but nothing on this
 * machine or its network besides the run's own two origins.
 * @sideEffect Starts a browser with its profile in `profileDir`, and clears that profile's cookies.
 * @throws `MissingBrowserError` when no browser is installed, and an `Error` when the page crashes.
 */
export async function runInBrowser(
  hostUrl: string,
  run: PageRun,
  options: {readonly timeoutMs: number; readonly profileDir: string}
): Promise<BrowserRun> {
  const context = await launch(options.profileDir);
  try {
    // One notebook's cookies must not ride along with the next one's requests.
    await context.clearCookies();
    await blockLocalNetwork(context, [new URL(hostUrl).origin, run.sandboxOrigin]);
    const page = context.pages()[0] ?? (await context.newPage());
    await page.setViewportSize(VIEWPORT);
    await page.goto(hostUrl);
    await page.waitForFunction(() => typeof (window as Window & RunWindow).typerionRun === 'function');
    await page.evaluate(sent => (window as Window & RunWindow).typerionRun?.(sent), run);
    const isTimedOut = await waitForRun(page, options.timeoutMs);
    const events = await page.evaluate(() => (window as Window & RunWindow).typerionEvents ?? []);
    return {events, isTimedOut};
  } finally {
    await context.close();
  }
}

/**
 * Whether the run's time ran out before it finished.
 * @throws When the page crashes or closes first, rather than waiting out the time.
 */
async function waitForRun(page: Page, timeoutMs: number): Promise<boolean> {
  const crashed = new Promise<never>((_resolve, reject) => {
    page.once('crash', () => reject(new Error('The browser page running the notebook crashed.')));
  });
  const finished = page
    .waitForFunction(() => (window as Window & RunWindow).typerionDone === true, undefined, {
      timeout: timeoutMs
    })
    .then(() => false)
    .catch((error: unknown) => {
      if (error instanceof errors.TimeoutError) {
        return true;
      }
      throw error;
    });
  return Promise.race([finished, crashed]);
}

/**
 * Aborts every request and closes every WebSocket to this machine or its local network but `allowed`,
 * from the page, its frames and their workers. A name that only resolves to such an address, and a
 * shared worker's requests, aren't caught here.
 * @sideEffect Routes the context's requests and WebSockets.
 */
async function blockLocalNetwork(context: BrowserContext, allowed: readonly string[]): Promise<void> {
  const isRefused = (url: URL): boolean => !allowed.includes(url.origin) && checkIsLocalHost(url.hostname);
  await context.route('**/*', async route => {
    if (isRefused(new URL(route.request().url()))) {
      await route.abort('blockedbyclient');
      return;
    }
    await route.fallback();
  });
  await context.routeWebSocket(isRefused, async socket => {
    await socket.close();
  });
}

function checkIsLocalHost(hostname: string): boolean {
  // A trailing dot names the same host, as `localhost.` does.
  const host = hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (LOOPBACK_NAME.test(host)) {
    return true;
  }
  const version = isIP(host);
  if (version === 4) {
    return PRIVATE_IPV4.test(host);
  }
  return version === 6 && PRIVATE_IPV6.test(host);
}

/**
 * An installed Chrome, else Playwright's headless shell. Only a missing browser falls through, so a
 * Chrome that fails to start, as on a profile another run holds, says why.
 * @sideEffect Starts a browser.
 * @throws `MissingBrowserError` when neither is installed.
 */
async function launch(profileDir: string): Promise<BrowserContext> {
  try {
    return await chromium.launchPersistentContext(profileDir, {...LAUNCH_OPTIONS, channel: 'chrome'});
  } catch (error) {
    if (!checkIsMissingBrowser(error)) {
      throw error;
    }
  }
  try {
    return await chromium.launchPersistentContext(profileDir, LAUNCH_OPTIONS);
  } catch (error) {
    if (checkIsMissingBrowser(error)) {
      throw new MissingBrowserError();
    }
    throw error;
  }
}

function checkIsMissingBrowser(error: unknown): boolean {
  return error instanceof Error && MISSING_BROWSER.test(error.message);
}
