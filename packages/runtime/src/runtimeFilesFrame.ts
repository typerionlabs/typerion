/*
 * The shared runtime files origin's frame on the app's page: a hidden frame that hands every notebook's
 * sandbox the Python and R files, so a browser that keys its cache by site keeps each file once. It is
 * made only when a notebook first starts Python or R, never with the page, and once per page.
 */

import {RUNTIME_FILES_PAGE_PATH} from '#/frames.ts';
import {RUNTIME_FILES_PORT_MESSAGE, RUNTIME_FILES_READY_MESSAGE} from '#/runtimeFiles.ts';
import {PARENT_ORIGIN_PARAM} from '#/schemas/messages.ts';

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

/** Each origin's frame, once it says it is the page, or undefined when it won't. Made on first use. */
const framesByOrigin = new Map<string, Promise<Window | undefined>>();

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

/** @sideEffect Adds the page's hidden frame on first use, and posts a port to it. */
async function openPort(origin: string): Promise<MessagePort | undefined> {
  const loading = framesByOrigin.get(origin) ?? loadFrame(origin);
  framesByOrigin.set(origin, loading);
  const page = await loading;
  if (page === undefined) {
    return undefined;
  }
  const channel = new MessageChannel();
  page.postMessage(RUNTIME_FILES_PORT_MESSAGE, origin, [channel.port1]);
  return channel.port2;
}

/**
 * The frame's window once it says it is the page, or undefined when it loads without saying so, as an
 * error page or a blocked one does, so Python and R go to their CDNs at once.
 * @sideEffect Adds the hidden frame to the page, and listens for its word.
 */
function loadFrame(origin: string): Promise<Window | undefined> {
  return new Promise(resolve => {
    const frame = document.createElement('iframe');
    const settle = (page: Window | undefined): void => {
      window.removeEventListener('message', onMessage);
      resolve(page);
    };
    const onMessage = (event: MessageEvent): void => {
      const isFromPage = event.source === frame.contentWindow && event.origin === origin;
      if (isFromPage && event.data === RUNTIME_FILES_READY_MESSAGE) {
        settle(frame.contentWindow ?? undefined);
      }
    };
    window.addEventListener('message', onMessage);
    frame.hidden = true;
    frame.tabIndex = -1;
    frame.title = 'Runtime files';
    frame.setAttribute('aria-hidden', 'true');
    frame.addEventListener('load', () => setTimeout(() => settle(undefined), READY_GRACE_MS), {once: true});
    setTimeout(() => settle(undefined), RUNTIME_FILES_LOAD_TIMEOUT_MS);
    const url = new URL(RUNTIME_FILES_PAGE_PATH, origin);
    url.searchParams.set(PARENT_ORIGIN_PARAM, window.location.origin);
    frame.src = url.href;
    document.body.append(frame);
  });
}
