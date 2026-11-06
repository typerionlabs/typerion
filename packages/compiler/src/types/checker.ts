import type {Notebook} from '@typerionlabs/format';

import type {BuildResult, DependencyResolution} from '#/types/compile.ts';

/*
 * Types.
 */

/** A check's answer: the build, or why the checker couldn't give one. */
export type CheckOutcome =
  | {readonly kind: 'checked'; readonly result: BuildResult}
  | {readonly kind: 'crashed'; readonly message: string};

export type CheckerRequest =
  | {readonly kind: 'check'; readonly id: number; readonly notebook: Notebook}
  | {readonly kind: 'resolved'; readonly id: number; readonly resolution: DependencyResolution};

/**
 * What the worker sends back: a check's outcome, a node it needs the page's resolver to find, or word
 * that it's still making progress.
 */
export type CheckerReply =
  | (CheckOutcome & {readonly id: number})
  | {readonly kind: 'resolve'; readonly id: number; readonly specifier: string}
  | {readonly kind: 'progress'};

/** The worker as the page sees it, which a test can stand in for. */
export type CheckerWorker = {
  readonly postMessage: (request: CheckerRequest) => void;
  readonly addEventListener: {
    (type: 'message', listener: (event: {readonly data: CheckerReply}) => void): void;
    (type: 'error' | 'messageerror', listener: () => void): void;
  };
  readonly terminate: () => void;
};

export type CheckerPort = {
  readonly postMessage: (reply: CheckerReply) => void;
  readonly addEventListener: (
    type: 'message',
    listener: (event: {readonly data: CheckerRequest}) => void
  ) => void;
};
