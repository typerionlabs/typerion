/*
 * Notebooks have separate sandbox origins but share one site on the hosted domain. This page gives
 * them one fetching origin and stable file URLs across notebook changes, including when their cache
 * partitions differ. The app hands it a port for each sandbox, and it reads only its own files.
 */

import * as v from 'valibot';

import {
  findRuntimeFile,
  RUNTIME_FILE_PROGRESS_MS,
  RUNTIME_FILES_PORT_MESSAGE,
  RUNTIME_FILES_READY_MESSAGE
} from '#/runtimeFiles.ts';
import type {RuntimeFile} from '#/runtimeFiles.ts';
import {fetchPinnedFile} from '#/sandbox/pinnedFiles.ts';
import {runtimeFileRequestSchema} from '#/schemas/runtimeFiles.ts';
import type {RuntimeFileAnswer} from '#/schemas/runtimeFiles.ts';

/*
 * Types.
 */

export type PageWindow = {
  readonly parent: Pick<Window, 'postMessage'>;
  readonly addEventListener: (type: 'message', listener: (event: MessageEvent) => void) => void;
};

/** One read of a file, which every request for it shares while it is under way. */
type SharedRead = {
  readonly result: Promise<{readonly bytes: ArrayBuffer} | {readonly error: string}>;
  readonly listeners: Set<(receivedBytes: number) => void>;
};

/*
 * Constants.
 */

/**
 * Requests waiting across every port, at most. Each notebook's runtime asks for a handful of files, so
 * only a frame flooding the page reaches this.
 */
const MAX_WAITING_REQUESTS = 64;

const readsByKey = new Map<string, SharedRead>();

const waiting = {count: 0};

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
      // On the port too, so the app can tell this page from one that has since crashed.
      port.postMessage(RUNTIME_FILES_READY_MESSAGE);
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
 * Acknowledges each request at once, reports its progress, then answers it with the file's checked bytes
 * or why it has none. A message that isn't a request names no request to answer, so it is dropped. Every
 * notebook in the tab shares this page, so a port holds one request per file at a time, and the page
 * one read per file, which every port asking for it shares.
 * @sideEffect Listens and posts on `port`, and reads files of this origin.
 */
function serveRuntimeFiles(port: MessagePort): void {
  const asking = new Set<string>();
  port.addEventListener('message', async event => {
    const parsed = v.safeParse(runtimeFileRequestSchema, event.data);
    if (!parsed.success) {
      return;
    }
    const {id, key} = parsed.output;
    if (asking.has(key)) {
      port.postMessage({
        id,
        error: `${key} is already being read for this frame.`
      } satisfies RuntimeFileAnswer);
      return;
    }
    if (waiting.count >= MAX_WAITING_REQUESTS) {
      port.postMessage({
        id,
        error: `This page is answering too many requests to take ${key}.`
      } satisfies RuntimeFileAnswer);
      return;
    }
    asking.add(key);
    waiting.count += 1;
    port.postMessage({id, accepted: true} satisfies RuntimeFileAnswer);
    try {
      const answer = await answerRequest(id, key, receivedBytes => {
        port.postMessage({id, progress: receivedBytes} satisfies RuntimeFileAnswer);
      });
      const transfer = 'bytes' in answer ? [answer.bytes] : [];
      port.postMessage(answer, transfer);
    } finally {
      asking.delete(key);
      waiting.count -= 1;
    }
  });
  port.start();
}

/**
 * The answer to one request: a copy of the shared read's bytes, since each answer transfers its own.
 * @sideEffect Reads a file of this origin, or joins the read already under way.
 */
async function answerRequest(
  id: number,
  key: string,
  onProgress: (receivedBytes: number) => void
): Promise<RuntimeFileAnswer> {
  const file = findRuntimeFile(key);
  if (file === undefined) {
    return {id, error: `${key} isn't a runtime file this origin serves.`};
  }
  const read = readsByKey.get(key) ?? startRead(file);
  read.listeners.add(onProgress);
  try {
    const result = await read.result;
    return 'bytes' in result ? {id, bytes: result.bytes.slice(0)} : {id, error: result.error};
  } finally {
    read.listeners.delete(onProgress);
  }
}

/**
 * One read of a file of this origin, sent with no credentials, since every runtime file is public, and
 * failed once its bytes stop arriving, so no request waits on it forever.
 * @sideEffect Fetches the file, and records the read until it ends.
 */
function startRead(file: RuntimeFile): SharedRead {
  const listeners = new Set<(receivedBytes: number) => void>();
  const progress = {sentAt: Number.NEGATIVE_INFINITY};
  const onProgress = (receivedBytes: number): void => {
    const now = Date.now();
    if (now - progress.sentAt < RUNTIME_FILE_PROGRESS_MS) {
      return;
    }
    progress.sentAt = now;
    for (const listener of listeners) {
      listener(receivedBytes);
    }
  };
  const result = fetchPinnedFile(
    {url: file.servedPath, sha256: file.sha256},
    {credentials: 'omit', onProgress}
  )
    .then(bytes => ({bytes}))
    .catch((error: unknown) => ({error: `${file.key} couldn't be read: ${describeError(error)}`}))
    .finally(() => readsByKey.delete(file.key));
  const read = {result, listeners};
  readsByKey.set(file.key, read);
  return read;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
