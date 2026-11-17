/*
 * The shared runtime files origin's frame on the app's page: a hidden frame that hands every notebook's
 * sandbox the Python and R files, so a browser that keys its cache by site keeps each file once. It is
 * made only when a notebook first starts Python or R, never with the page, and once per page.
 */

import {RUNTIME_FILES_PAGE_PATH} from '#/frames.ts';
import {RUNTIME_FILES_PORT_MESSAGE, RUNTIME_FILES_READY_MESSAGE} from '#/runtimeFiles.ts';
import {PARENT_ORIGIN_PARAM} from '#/schemas/messages.ts';

/*
 * Types.
 */

type LoadedFrame = {readonly element: HTMLIFrameElement; readonly page: Window};

/*
 * Constants.
 */

/**
 * Past this, from when the frame is made, Python and R load from their CDNs rather than wait. Long
 * enough for a distant reader's first fetch of the page, and shorter than the runtime's own wait for the
 * answer, so the runtime always hears one.
 */
export const RUNTIME_FILES_LOAD_TIMEOUT_MS = 3_500;

/**
 * How long a frame that has loaded may still take to say it is the page. Its script says so before it
 * finishes loading, so a frame quiet past this is an error page, or blocked.
 */
const READY_GRACE_MS = 50;

/**
 * After a frame fails, the page asks no more of its origin for this long, so a broken origin costs a
 * notebook's start one wait a minute at most, and a mended one is back within a minute.
 */
const RETRY_AFTER_MS = 60_000;

/**
 * How long the page may take to greet a new port. It does so as it takes the port, so one that stays
 * quiet past this has crashed since it loaded.
 */
const PORT_GREETING_MS = 1_000;

/** Each origin's frame while it loads or works, or when it last failed. */
const framesByOrigin = new Map<
  string,
  {readonly loading: Promise<LoadedFrame | undefined>} | {readonly failedAt: number}
>();

/**
 * Opens ports to the page on `origin`, one per notebook frame that asks, or undefined when its frame
 * didn't load.
 * @throws When `origin` isn't an origin, so a malformed setting fails where the host is made.
 */
export function createRuntimeFilesPortOpener(origin: string): () => Promise<MessagePort | undefined> {
  if (URL.parse(origin)?.origin !== origin) {
    throw new Error(
      `The runtime files origin must be an origin, such as https://runtime.example, not "${origin}".`
    );
  }
  return () => openPort(origin);
}

/*
 * Helpers.
 */

/**
 * A port the page has greeted, or undefined when its frame failed, now or within `RETRY_AFTER_MS`.
 * @sideEffect Adds the page's hidden frame on first use, posts a port to it, and removes a frame that
 * fails.
 */
async function openPort(origin: string): Promise<MessagePort | undefined> {
  const known = framesByOrigin.get(origin);
  if (known !== undefined && 'failedAt' in known && Date.now() - known.failedAt < RETRY_AFTER_MS) {
    return undefined;
  }
  const loading = known !== undefined && 'loading' in known ? known.loading : loadFrame(origin);
  framesByOrigin.set(origin, {loading});
  const frame = await loading;
  if (frame === undefined) {
    framesByOrigin.set(origin, {failedAt: Date.now()});
    return undefined;
  }
  const channel = new MessageChannel();
  const greeting = waitForGreeting(channel.port2);
  frame.page.postMessage(RUNTIME_FILES_PORT_MESSAGE, origin, [channel.port1]);
  if (await greeting) {
    return channel.port2;
  }
  channel.port2.close();
  frame.element.remove();
  framesByOrigin.set(origin, {failedAt: Date.now()});
  return undefined;
}

/**
 * Whether the page greets `port` within `PORT_GREETING_MS`.
 * @sideEffect Listens on `port` until the greeting or the deadline.
 */
function waitForGreeting(port: MessagePort): Promise<boolean> {
  return new Promise(resolve => {
    const settle = (isGreeted: boolean): void => {
      clearTimeout(timer);
      port.removeEventListener('message', onMessage);
      resolve(isGreeted);
    };
    const onMessage = (event: MessageEvent): void => {
      if (event.data === RUNTIME_FILES_READY_MESSAGE) {
        settle(true);
      }
    };
    const timer = setTimeout(() => settle(false), PORT_GREETING_MS);
    port.addEventListener('message', onMessage);
    port.start();
  });
}

/**
 * The frame once it says it is the page, or undefined when it loads without saying so, as an error page
 * or a blocked one does, so Python and R go to their CDNs at once. A frame that fails leaves the page.
 * @sideEffect Adds the hidden frame to the page, listens for its word, and removes it on failure.
 */
function loadFrame(origin: string): Promise<LoadedFrame | undefined> {
  return new Promise(resolve => {
    const element = document.createElement('iframe');
    const state = {isSettled: false};
    const settle = (page: Window | null | undefined): void => {
      if (state.isSettled) {
        return;
      }
      state.isSettled = true;
      window.removeEventListener('message', onMessage);
      if (page === undefined || page === null) {
        element.remove();
        resolve(undefined);
        return;
      }
      resolve({element, page});
    };
    const onMessage = (event: MessageEvent): void => {
      const isFromPage = event.source === element.contentWindow && event.origin === origin;
      if (isFromPage && event.data === RUNTIME_FILES_READY_MESSAGE) {
        settle(element.contentWindow);
      }
    };
    window.addEventListener('message', onMessage);
    element.hidden = true;
    element.tabIndex = -1;
    element.title = 'Runtime files';
    element.setAttribute('aria-hidden', 'true');
    element.addEventListener('load', () => setTimeout(() => settle(undefined), READY_GRACE_MS), {once: true});
    setTimeout(() => settle(undefined), RUNTIME_FILES_LOAD_TIMEOUT_MS);
    const url = new URL(RUNTIME_FILES_PAGE_PATH, origin);
    url.searchParams.set(PARENT_ORIGIN_PARAM, window.location.origin);
    element.src = url.href;
    document.body.append(element);
  });
}
