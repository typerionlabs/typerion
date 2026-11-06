/*
 * The check the compiler puts at the top of every loop in a TypeScript cell. A loop that never pauses
 * freezes the whole tab in a browser that runs the frame in the app's own process, such as Safari. This
 * catches mistakes, not a hostile notebook: the sandbox origin is what contains one.
 */

/*
 * Constants.
 */

const LOOP_CHECK_KEY = Symbol.for('typerion.loopCheck');

const LOOP_BUDGET_MS = 5000;

export const LOOP_STOPPED_MESSAGE = `Stopped a loop that ran ${LOOP_BUDGET_MS / 1000} s without a pause. Add one, such as await new Promise(resolve => setTimeout(resolve)), to let it run on.`;

/**
 * The property is locked, so no cell can turn the guard off, not even with code built at run time by
 * `new Function`, which the compiler's check of names never sees.
 * @sideEffect Defines a symbol-keyed property on `globalThis`.
 */
export function installLoopCheck(): void {
  const channel = new MessageChannel();
  const waiting: (() => void)[] = [];
  channel.port1.onmessage = () => {
    for (const onPause of waiting.splice(0)) {
      onPause();
    }
  };
  // Bound now, so a cell that replaces `performance.now` or `postMessage` later can't stop the clock.
  const now = performance.now.bind(performance);
  const postPause = channel.port2.postMessage.bind(channel.port2);
  const check = createLoopCheck({
    now,
    afterPause: onPause => {
      waiting.push(onPause);
      postPause(undefined);
    }
  });
  Object.defineProperty(globalThis, LOOP_CHECK_KEY, {
    value: check,
    writable: false,
    enumerable: false,
    configurable: false
  });
}

/**
 * It keeps throwing until the stretch ends, so code that catches the error and loops on is stopped
 * again at once.
 */
export function createLoopCheck(clock: {
  readonly now: () => number;
  readonly afterPause: (onPause: () => void) => void;
}): () => void {
  const stretch: {startedAt: number | undefined} = {startedAt: undefined};
  return () => {
    const now = clock.now();
    if (stretch.startedAt === undefined) {
      stretch.startedAt = now;
      clock.afterPause(() => {
        stretch.startedAt = undefined;
      });
      return;
    }
    if (now - stretch.startedAt > LOOP_BUDGET_MS) {
      throw createLoopStopped();
    }
  };
}

/*
 * Helpers.
 */

/** Frames would point into the check Typerion added, at a column the author's own line doesn't have. */
function createLoopStopped(): Error {
  const error = new Error(LOOP_STOPPED_MESSAGE);
  error.stack = `${error.name}: ${error.message}`;
  return error;
}
