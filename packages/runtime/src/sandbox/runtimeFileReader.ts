/*
 * A sandbox frame's reader of runtime files. It asks the shared origin's page over the port the app
 * handed the frame, and checks each answer against the file's pin. Without a port, or when the page
 * fails, it reads the file from its CDN instead and says so.
 */

import * as v from 'valibot';

import {checkHasPinnedHash, findRuntimeFile} from '#/runtimeFiles.ts';
import type {RuntimeFile} from '#/runtimeFiles.ts';
import {checkPinnedHash} from '#/sandbox/pinnedFiles.ts';
import {answerIdSchema, runtimeFileAnswerSchema} from '#/schemas/runtimeFiles.ts';
import type {RuntimeFileAnswer, RuntimeFileRequest} from '#/schemas/runtimeFiles.ts';

/*
 * Types.
 */

export type RuntimeFileReader = {
  /** The file's bytes, which match its pin. Throws for a key no release lists. */
  readonly read: (key: string) => Promise<ArrayBuffer>;
};

export type ReaderOptions = {
  /** The page's port, or undefined when the app has none to give. */
  readonly port: MessagePort | undefined;
  /** The file from its CDN. */
  readonly fetchUpstream: (file: RuntimeFile) => Promise<ArrayBuffer>;
  /** Told each time a file comes from its CDN because the page failed, so the app can count it. */
  readonly onFallback: (key: string, reason: string) => void;
  /** How long a request waits for the page to acknowledge it. */
  readonly ackTimeoutMs?: number;
};

/** The page's checked bytes, or why the file must come from its CDN. */
type PageResult =
  | {readonly kind: 'bytes'; readonly bytes: ArrayBuffer}
  | {readonly kind: 'failed'; readonly reason: string};

type PageAnswer = Exclude<RuntimeFileAnswer, {readonly accepted: true}>;

/*
 * Constants.
 */

/**
 * The page acknowledges a request as soon as it takes it, so one that hasn't within this has stopped,
 * and the file comes from its CDN rather than holding up R or Python's start. Once acknowledged, a
 * request waits for its bytes however long a slow connection takes.
 */
const ACK_TIMEOUT_MS = 2_000;

/** @sideEffect Listens on `options.port`. */
export function createRuntimeFileReader(options: ReaderOptions): RuntimeFileReader {
  const {port, ackTimeoutMs = ACK_TIMEOUT_MS} = options;
  const pending = new Map<number, (answer: RuntimeFileAnswer | undefined) => void>();
  // After one missed acknowledgement every file goes straight to its CDN, rather than each waiting out
  // a timeout of its own.
  const state = {nextId: 0, isPageDown: false};
  port?.addEventListener('message', (event: MessageEvent<unknown>) => {
    const parsed = v.safeParse(runtimeFileAnswerSchema, event.data);
    if (parsed.success) {
      pending.get(parsed.output.id)?.(parsed.output);
      return;
    }
    const named = v.safeParse(answerIdSchema, event.data);
    if (named.success) {
      pending.get(named.output.id)?.(undefined);
    }
  });
  port?.start();

  /**
   * The page's bytes or error, or a failure when it doesn't acknowledge the request in time. A late
   * answer after that finds no request waiting, and is dropped.
   * @sideEffect Posts on `pagePort`, and sets a timer until the acknowledgement.
   */
  function askPage(pagePort: MessagePort, key: string): Promise<PageResult> {
    const id = state.nextId;
    state.nextId += 1;
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        pending.delete(id);
        state.isPageDown = true;
        resolve({kind: 'failed', reason: `no answer within ${ackTimeoutMs} ms`});
      }, ackTimeoutMs);
      pending.set(id, answer => {
        clearTimeout(timer);
        if (answer !== undefined && 'accepted' in answer) {
          return;
        }
        pending.delete(id);
        resolve(readPageResult(answer));
      });
      pagePort.postMessage({id, key} satisfies RuntimeFileRequest);
    });
  }

  /** @sideEffect Async I/O, and tells `onFallback` when the page fails. */
  async function readThrough(file: RuntimeFile): Promise<ArrayBuffer> {
    if (port !== undefined && !state.isPageDown) {
      const result = await askPage(port, file.key);
      if (result.kind === 'bytes' && (await checkHasPinnedHash(result.bytes, file))) {
        return result.bytes;
      }
      const reason = result.kind === 'failed' ? result.reason : "its bytes don't match their pinned hash";
      options.onFallback(file.key, reason);
    }
    const bytes = await options.fetchUpstream(file);
    await checkPinnedHash(bytes, file);
    return bytes;
  }

  return {
    read: key => {
      const file = findRuntimeFile(key);
      if (file === undefined) {
        return Promise.reject(new Error(`${key} isn't a pinned runtime file.`));
      }
      return readThrough(file);
    }
  };
}

/*
 * Helpers.
 */

function readPageResult(answer: PageAnswer | undefined): PageResult {
  if (answer === undefined) {
    return {kind: 'failed', reason: 'its answer was malformed'};
  }
  if ('error' in answer) {
    return {kind: 'failed', reason: answer.error};
  }
  return {kind: 'bytes', bytes: answer.bytes};
}
