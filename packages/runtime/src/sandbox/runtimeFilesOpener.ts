/*
 * A sandbox frame's way to the shared runtime files origin. It asks the app for a port only when Python
 * or R first starts, so a notebook with neither never makes the app frame the page, and it asks once.
 * Without an answer, or with no port in it, every runtime file comes from its CDN.
 */

import * as v from 'valibot';

import type {RuntimeFile} from '#/runtimeFiles.ts';
import {createRuntimeFileReader} from '#/sandbox/runtimeFileReader.ts';
import type {RuntimeFileReader} from '#/sandbox/runtimeFileReader.ts';
import {runtimeFileRequestSchema} from '#/schemas/runtimeFiles.ts';
import type {RuntimeFileAnswer} from '#/schemas/runtimeFiles.ts';

/*
 * Types.
 */

export type RuntimeFilesOpener = {
  /** The reader, on the app's port when it gave one. Asks the app on the first call only. */
  readonly open: () => Promise<RuntimeFileReader>;
  /** The app's answer: the page's port, or undefined for none. */
  readonly receive: (port: MessagePort | undefined) => void;
  /**
   * Answers a runtime Worker's requests on `port` with each file's checked bytes, or why there are
   * none. The first request opens the reader.
   */
  readonly serve: (port: MessagePort) => void;
};

export type OpenerOptions = {
  /** Asks the app for a port, which it answers through `receive`. */
  readonly request: () => void;
  readonly fetchUpstream: (file: RuntimeFile) => Promise<ArrayBuffer>;
  readonly onFallback: (key: string, reason: string) => void;
};

/*
 * Constants.
 */

/**
 * An app that never answers, such as one with no runtime files origin, leaves every file on its CDN.
 * Longer than the app waits for the page to load, so an app that gives up on the page still answers.
 */
export const ANSWER_TIMEOUT_MS = 4_000;

/** @sideEffect Asks the app through `options.request` on the first `open`. */
export function createRuntimeFilesOpener(options: OpenerOptions): RuntimeFilesOpener {
  const waiting: {
    answer: ((port: MessagePort | undefined) => void) | undefined;
    opened: Promise<RuntimeFileReader> | undefined;
  } = {answer: undefined, opened: undefined};

  /** @sideEffect Asks the app, and waits for its answer up to `ANSWER_TIMEOUT_MS`. */
  async function requestPort(): Promise<RuntimeFileReader> {
    const port = await new Promise<MessagePort | undefined>(resolve => {
      const timer = setTimeout(() => resolve(undefined), ANSWER_TIMEOUT_MS);
      waiting.answer = answer => {
        clearTimeout(timer);
        resolve(answer);
      };
      options.request();
    });
    waiting.answer = undefined;
    return createRuntimeFileReader({
      port,
      fetchUpstream: options.fetchUpstream,
      onFallback: options.onFallback
    });
  }

  const open = (): Promise<RuntimeFileReader> => {
    waiting.opened ??= requestPort();
    return waiting.opened;
  };

  return {
    open,
    // A port that comes after the wait, or a second one, would hold the shared page open for nothing.
    receive: port => {
      if (waiting.answer === undefined) {
        port?.close();
        return;
      }
      waiting.answer(port);
    },
    serve: port => serveWorker(port, open)
  };
}

/*
 * Helpers.
 */

/**
 * A Worker's channel isn't its alone, since notebook code shares its origin, so each request is parsed,
 * and the Worker checks each file's hash again.
 * @sideEffect Listens and posts on `port`, and reads files through the reader `open` gives.
 */
function serveWorker(port: MessagePort, open: () => Promise<RuntimeFileReader>): void {
  port.addEventListener('message', async event => {
    const parsed = v.safeParse(runtimeFileRequestSchema, event.data);
    if (!parsed.success) {
      return;
    }
    const {id, key} = parsed.output;
    try {
      const bytes = await (await open()).read(key);
      port.postMessage({id, bytes} satisfies RuntimeFileAnswer, [bytes]);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      port.postMessage({id, error: message} satisfies RuntimeFileAnswer);
    }
  });
  port.start();
}
