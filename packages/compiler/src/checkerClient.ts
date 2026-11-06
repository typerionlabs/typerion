import type {Notebook} from '@typerionlabs/format';

import type {CheckerReply, CheckerWorker, CheckOutcome} from '#/types/checker.ts';
import type {DependencyResolution, DependencyResolver} from '#/types/compile.ts';

/*
 * Types.
 */

/** Checks notebooks off the page's main thread. */
export type NotebookChecker = {
  /** Never rejects: a checker that crashed or was stopped answers `crashed`, and the next check recovers. */
  readonly check: (notebook: Notebook) => Promise<CheckOutcome>;
  /** Stops the worker. A later check starts a new one. */
  readonly dispose: () => void;
};

/*
 * Constants.
 */

const STOPPED_MESSAGE = 'The checker was stopped.';

const DIED_MESSAGE = 'The checker stopped unexpectedly. The next check starts it again.';

/**
 * How long the worker may go with checks waiting and no sign of progress before it's taken as stuck and
 * replaced. Progress is any message from it, each fetch it makes settling among them, and each answer
 * the resolver gives. A slow first check keeps making progress, so it's never cut off, and each fetch
 * has its own 30-second deadline. The ceilings on packages' declarations bound how many fetches a check
 * makes, so no check needs a cap on its whole length.
 */
const NO_PROGRESS_MS = 60_000;

const STALLED_MESSAGE = `The checker made no progress for ${NO_PROGRESS_MS / 1000} s. The next check starts it again.`;

/**
 * A checker over the worker `startWorker` starts. The worker starts on the first check, never sooner,
 * and a worker that dies settles every check it held and is replaced on the next.
 * @sideEffect The returned checker starts and stops workers.
 */
export function createCheckerClient(
  startWorker: () => CheckerWorker,
  resolve: DependencyResolver
): NotebookChecker {
  // `let` because a worker that died or was stopped is replaced on the next check.
  let worker: CheckerWorker | undefined;
  const pending = new Map<number, (outcome: CheckOutcome) => void>();
  // `let` because each check takes the next id.
  let nextCheckId = 0;
  // `let` because each sign of progress starts it again.
  let watchdog: ReturnType<typeof setTimeout> | undefined;

  /** Starts the wait for the next sign of progress, while any check is waiting. */
  const rearm = (): void => {
    clearTimeout(watchdog);
    watchdog = undefined;
    if (pending.size > 0) {
      watchdog = setTimeout(() => {
        stop(STALLED_MESSAGE);
      }, NO_PROGRESS_MS);
    }
  };

  const settleAll = (message: string): void => {
    for (const settle of pending.values()) {
      settle({kind: 'crashed', message});
    }
    pending.clear();
  };

  const stop = (message: string): void => {
    worker?.terminate();
    worker = undefined;
    settleAll(message);
    rearm();
  };

  /** An answer the worker can't be sent, such as one holding a function, fails that node's import. */
  const answerResolve = async (current: CheckerWorker, id: number, specifier: string): Promise<void> => {
    const resolution = await resolveSafely(resolve, specifier);
    try {
      current.postMessage({kind: 'resolved', id, resolution});
    } catch (error) {
      const reason = `the resolver's answer couldn't be sent to the checker: ${describeError(error)}`;
      current.postMessage({kind: 'resolved', id, resolution: {kind: 'failed', reason}});
    }
    rearm();
  };

  const readWorker = (): CheckerWorker => {
    if (worker !== undefined) {
      return worker;
    }
    const started = startWorker();
    started.addEventListener('message', ({data}: {readonly data: CheckerReply}) => {
      if (data.kind === 'resolve') {
        void answerResolve(started, data.id, data.specifier);
      } else if (data.kind !== 'progress') {
        pending.get(data.id)?.(readOutcome(data));
        pending.delete(data.id);
      }
      rearm();
    });
    const onDeath = (): void => {
      if (worker === started) {
        stop(DIED_MESSAGE);
      }
    };
    started.addEventListener('error', onDeath);
    started.addEventListener('messageerror', onDeath);
    worker = started;
    return started;
  };

  return {
    check: notebook => {
      const id = nextCheckId;
      nextCheckId += 1;
      const outcome = new Promise<CheckOutcome>(settle => pending.set(id, settle));
      try {
        readWorker().postMessage({kind: 'check', id, notebook});
      } catch (error) {
        pending.get(id)?.({kind: 'crashed', message: describeError(error)});
        pending.delete(id);
      }
      rearm();
      return outcome;
    },
    dispose: () => {
      stop(STOPPED_MESSAGE);
    }
  };
}

/*
 * Helpers.
 */

function readOutcome(reply: CheckOutcome & {readonly id: number}): CheckOutcome {
  if (reply.kind === 'checked') {
    return {kind: 'checked', result: reply.result};
  }
  return {kind: 'crashed', message: reply.message};
}

/** A resolver that threw fails its node's import, in the resolver's own words, rather than the check. */
async function resolveSafely(resolve: DependencyResolver, specifier: string): Promise<DependencyResolution> {
  try {
    return await resolve(specifier);
  } catch (error) {
    return {kind: 'failed', reason: describeError(error)};
  }
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
