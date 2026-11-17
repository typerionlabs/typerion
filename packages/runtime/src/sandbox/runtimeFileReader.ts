/*
 * A sandbox frame's reader of runtime files. It asks the shared origin's page over the port the app
 * handed the frame, and checks each answer against the file's pin. Without a port, or when the page
 * fails, it reads the file from its CDN instead and says so.
 */

import * as v from 'valibot';

import {checkHasPinnedHash, findRuntimeFile, RUNTIME_FILE_PROGRESS_MS} from '#/runtimeFiles.ts';
import type {RuntimeFile} from '#/runtimeFiles.ts';
import {STALL_MS} from '#/sandbox/moduleLoad.ts';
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
  /** How long an acknowledged request waits for its next sign of life. */
  readonly answerStallMs?: number;
};

/** The page's checked bytes, or why the file must come from its CDN. */
type PageResult =
  | {readonly kind: 'bytes'; readonly bytes: ArrayBuffer}
  | {readonly kind: 'failed'; readonly reason: string};

type PageAnswer = Exclude<RuntimeFileAnswer, {readonly accepted: true} | {readonly progress: number}>;

/** What reaches a waiting request: one of its answers, a malformed one, or the port's close. */
type PageEvent = RuntimeFileAnswer | 'malformed' | 'closed';

/*
 * Constants.
 */

/**
 * The page acknowledges a request as soon as it takes it, so one that hasn't within this has stopped,
 * and the file comes from its CDN rather than holding up R or Python's start.
 */
const ACK_TIMEOUT_MS = 2_000;

/**
 * Once acknowledged, a request waits as long as bytes keep arriving, however slow the connection. Unlike
 * the original, which then waited with no timer at all, a page that crashes, or a port that closes
 * mid-file, would otherwise hold Python or R's start forever. The page reports progress at least every
 * `RUNTIME_FILE_PROGRESS_MS` while bytes arrive, and fails its own fetch after `STALL_MS` without any,
 * so only a page that has stopped answering misses this.
 */
const ANSWER_STALL_MS = STALL_MS + 5 * RUNTIME_FILE_PROGRESS_MS;

/** @sideEffect Listens on `options.port`. */
export function createRuntimeFileReader(options: ReaderOptions): RuntimeFileReader {
  const {port, ackTimeoutMs = ACK_TIMEOUT_MS, answerStallMs = ANSWER_STALL_MS} = options;
  const pending = new Map<number, (event: PageEvent) => void>();
  // After one missed deadline every file goes straight to its CDN, rather than each waiting out a
  // timeout of its own.
  const state = {nextId: 0, isPageDown: false};
  port?.addEventListener('message', (event: MessageEvent<unknown>) => {
    const parsed = v.safeParse(runtimeFileAnswerSchema, event.data);
    if (parsed.success) {
      pending.get(parsed.output.id)?.(parsed.output);
      return;
    }
    const named = v.safeParse(answerIdSchema, event.data);
    if (named.success) {
      pending.get(named.output.id)?.('malformed');
    }
  });
  // Where the browser says so, a page that crashed or closed its end ends every request at once.
  port?.addEventListener('close', () => {
    state.isPageDown = true;
    for (const hear of pending.values()) {
      hear('closed');
    }
  });
  port?.start();

  /**
   * The page's bytes or error, or a failure when it doesn't acknowledge the request in time, or stops
   * answering after it has. A late answer after that finds no request waiting, and is dropped.
   * @sideEffect Posts on `pagePort`, and keeps a timer until the request ends.
   */
  function askPage(pagePort: MessagePort, key: string): Promise<PageResult> {
    const id = state.nextId;
    state.nextId += 1;
    return new Promise(resolve => {
      const watch: {timer: ReturnType<typeof setTimeout> | undefined} = {timer: undefined};
      const finish = (result: PageResult): void => {
        clearTimeout(watch.timer);
        pending.delete(id);
        resolve(result);
      };
      const waitUpTo = (ms: number, reason: string): void => {
        clearTimeout(watch.timer);
        watch.timer = setTimeout(() => {
          state.isPageDown = true;
          finish({kind: 'failed', reason});
        }, ms);
      };
      waitUpTo(ackTimeoutMs, `no answer within ${ackTimeoutMs} ms`);
      pending.set(id, event => {
        if (event === 'closed') {
          finish({kind: 'failed', reason: 'its port closed'});
          return;
        }
        if (event !== 'malformed' && ('accepted' in event || 'progress' in event)) {
          waitUpTo(answerStallMs, `it stopped answering for ${answerStallMs} ms`);
          return;
        }
        finish(readPageResult(event === 'malformed' ? undefined : event));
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
