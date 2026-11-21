/*
 * Runs a prepared notebook in headless Chromium and reads back what each cell did. It uses an installed
 * Chrome when there is one, and otherwise Playwright's headless shell when it's been downloaded. A
 * persistent profile keeps Pyodide, webR and npm packages in the browser's cache from one run to the
 * next.
 */

import {chromium, errors} from 'playwright-core';
import type {BrowserContext, Page} from 'playwright-core';

import {createLocalNetworkCheck} from '#/localNetwork.ts';
import type {HostRefusal, RefusedHost} from '#/localNetwork.ts';
import type {PageRun, RunEvent, RunWindow} from '#/runEvents.ts';

/*
 * Types.
 */

export type BrowserRun = {
  readonly events: readonly RunEvent[];
  readonly isTimedOut: boolean;
  readonly refusedHosts: readonly RefusedHost[];
};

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
    const refused = await blockLocalNetwork(context, [new URL(hostUrl).origin, run.sandboxOrigin]);
    const page = context.pages()[0] ?? (await context.newPage());
    await page.setViewportSize(VIEWPORT);
    await page.goto(hostUrl);
    await page.waitForFunction(() => typeof (window as Window & RunWindow).typerionRun === 'function');
    await page.evaluate(sent => (window as Window & RunWindow).typerionRun?.(sent), run);
    const isTimedOut = await waitForRun(page, options.timeoutMs);
    const events = await page.evaluate(() => (window as Window & RunWindow).typerionEvents ?? []);
    const refusedHosts = [...refused].map(([host, reason]) => ({host, reason}));
    return {events, isTimedOut, refusedHosts};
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
 * Aborts every request to this machine or its local network but `allowed`, from the page, its frames
 * and their workers, including by a public name that resolves there, and closes every such WebSocket
 * the page and its frames open. Not caught here: a redirect's later hops, which no route sees, a
 * worker's WebSockets, a shared worker's requests, and a name whose answer changes between this lookup
 * and the browser's.
 * @sideEffect Routes the context's requests and WebSockets, and records each refused host in the map it
 * returns.
 */
async function blockLocalNetwork(
  context: BrowserContext,
  allowed: readonly string[]
): Promise<ReadonlyMap<string, HostRefusal>> {
  const check = createLocalNetworkCheck(allowed);
  const refused = new Map<string, HostRefusal>();
  const checkIsRefused = async (url: URL): Promise<boolean> => {
    const reason = await check(url);
    if (reason !== undefined) {
      refused.set(url.hostname, reason);
    }
    return reason !== undefined;
  };
  await context.route('**/*', async route => {
    if (await checkIsRefused(new URL(route.request().url()))) {
      await route.abort('blockedbyclient');
      return;
    }
    await route.fallback();
  });
  // The matcher must answer at once, so every socket outside `allowed` is held here until its host checks.
  await context.routeWebSocket(
    url => !allowed.includes(url.origin),
    async socket => {
      if (await checkIsRefused(new URL(socket.url()))) {
        await socket.close();
        return;
      }
      socket.connectToServer();
    }
  );
  return refused;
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
