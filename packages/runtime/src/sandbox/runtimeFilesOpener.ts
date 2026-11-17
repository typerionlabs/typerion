/*
 * A sandbox frame's way to the shared runtime files origin. It asks the app for a port only when Python
 * or R first starts, so a notebook with neither never makes the app frame the page, and it asks once.
 * Without an answer, or with no port in it, every runtime file comes from its CDN.
 */

import type {RuntimeFile} from '#/runtimeFiles.ts';
import {createRuntimeFileReader} from '#/sandbox/runtimeFileReader.ts';
import type {RuntimeFileReader} from '#/sandbox/runtimeFileReader.ts';

/*
 * Types.
 */

export type RuntimeFilesOpener = {
  /** The reader, on the app's port when it gave one. Asks the app on the first call only. */
  readonly open: () => Promise<RuntimeFileReader>;
  /** The app's answer: the page's port, or undefined for none. */
  readonly receive: (port: MessagePort | undefined) => void;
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
const ANSWER_TIMEOUT_MS = 4_000;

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

  return {
    open: () => {
      waiting.opened ??= requestPort();
      return waiting.opened;
    },
    receive: port => {
      waiting.answer?.(port);
    }
  };
}
