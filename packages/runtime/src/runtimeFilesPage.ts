/*
 * The page on the shared runtime files origin. The app frames it once and hands it a port for each
 * sandbox frame. It reads files only from its own origin, so the browser caches each one once for every
 * notebook rather than once per notebook's site.
 */

import * as v from 'valibot';

import {
  checkHasPinnedHash,
  findRuntimeFile,
  RUNTIME_FILES_PORT_MESSAGE,
  RUNTIME_FILES_READY_MESSAGE
} from '#/runtimeFiles.ts';
import {runtimeFileRequestSchema} from '#/schemas/runtimeFiles.ts';
import type {RuntimeFileAnswer, RuntimeFileRequest} from '#/schemas/runtimeFiles.ts';

/*
 * Types.
 */

export type PageWindow = {
  readonly parent: Pick<Window, 'postMessage'>;
  readonly addEventListener: (type: 'message', listener: (event: MessageEvent) => void) => void;
};

/**
 * Serves runtime files on each port the page's parent hands it, and tells the parent it has started.
 * `parentOrigin` is the app origin the page's config allows, as `readParentOrigin` reads it.
 * @sideEffect Listens on `page` and on each port it takes, reads files of this origin, and posts to
 * `page.parent`.
 */
export function startRuntimeFilesPage(page: PageWindow, parentOrigin: string): void {
  page.addEventListener('message', event => {
    const port = readRuntimeFilesPort(event, page.parent, parentOrigin);
    if (port !== undefined) {
      serveRuntimeFiles(port);
    }
  });
  page.parent.postMessage(RUNTIME_FILES_READY_MESSAGE, parentOrigin);
}

/*
 * Helpers.
 */

/**
 * The port in a message from the page's own parent on the app's origin, or undefined for any other. A
 * notebook can't frame the page past its policy, but the check holds even if one did.
 */
function readRuntimeFilesPort(
  event: MessageEvent,
  parent: PageWindow['parent'],
  parentOrigin: string
): MessagePort | undefined {
  const isFromApp = event.source === parent && event.origin === parentOrigin;
  if (!isFromApp || event.data !== RUNTIME_FILES_PORT_MESSAGE) {
    return undefined;
  }
  return event.ports[0];
}

/**
 * Acknowledges each request at once, then answers it with the file's checked bytes or why it has none.
 * A message that isn't a request names no request to answer, so it is dropped.
 * @sideEffect Listens and posts on `port`, and reads files of this origin.
 */
function serveRuntimeFiles(port: MessagePort): void {
  port.addEventListener('message', async event => {
    const parsed = v.safeParse(runtimeFileRequestSchema, event.data);
    if (!parsed.success) {
      return;
    }
    port.postMessage({id: parsed.output.id, accepted: true} satisfies RuntimeFileAnswer);
    const answer = await answerRequest(parsed.output);
    const transfer = 'bytes' in answer ? [answer.bytes] : [];
    port.postMessage(answer, transfer);
  });
  port.start();
}

/** @sideEffect Reads a file of this origin. */
async function answerRequest({id, key}: RuntimeFileRequest): Promise<RuntimeFileAnswer> {
  const file = findRuntimeFile(key);
  if (file === undefined) {
    return {id, error: `${key} isn't a runtime file this origin serves.`};
  }
  try {
    const bytes = await readOwnFile(file.servedPath);
    if (!(await checkHasPinnedHash(bytes, file))) {
      return {id, error: `${key} on this origin doesn't match its pinned hash.`};
    }
    return {id, bytes};
  } catch (error) {
    return {id, error: `${key} couldn't be read: ${String(error)}`};
  }
}

/**
 * A file of this origin by path, sent with no credentials, since every runtime file is public.
 * @sideEffect Fetches the file.
 */
async function readOwnFile(path: string): Promise<ArrayBuffer> {
  const response = await fetch(path, {credentials: 'omit'});
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.arrayBuffer();
}
