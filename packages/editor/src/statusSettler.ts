/*
 * A status line changes only when there is something new to tell. A wait quicker than a person notices,
 * such as a cell's quick run, never flashes "Running…", and runs that follow one another, as a playing
 * clock's ticks or a dragged control's do, hold the last time shown until they stop. An error, an edit,
 * or any state that isn't a wait shows at once.
 */

/*
 * Types.
 */

/** Where a run stands: running or queued, finished cleanly, or anything else, shown at once. */
export type StatusPhase = 'busy' | 'finished' | 'other';

export type StatusSettler<Status> = {
  /** @sideEffect Shows `status` now or later, and replaces whatever it was going to show. */
  readonly update: (status: Status, phase: StatusPhase) => void;
  /** @sideEffect Cancels anything waiting to show. */
  readonly dispose: () => void;
};

/*
 * Constants.
 */

/** How long a run goes before "Running…" shows: the usual wait before a spinner. */
export const BUSY_DELAY_MS = 300;

/** How soon after one run another must start to count as the same burst, and how long a burst must stop. */
export const QUIET_MS = 500;

/**
 * Settles what `show` receives. `now` is the clock waits are measured by, which a test can drive.
 */
export function createStatusSettler<Status>(
  show: (status: Status) => void,
  now: () => number = () => performance.now()
): StatusSettler<Status> {
  const state: {
    latest: Status | undefined;
    busyTimer: ReturnType<typeof setTimeout> | undefined;
    quietTimer: ReturnType<typeof setTimeout> | undefined;
    busySince: number | undefined;
    lastFinishedAt: number | undefined;
  } = {
    latest: undefined,
    busyTimer: undefined,
    quietTimer: undefined,
    busySince: undefined,
    lastFinishedAt: undefined
  };
  const showLatest = (): void => {
    state.busyTimer = undefined;
    state.quietTimer = undefined;
    if (state.latest !== undefined) {
      show(state.latest);
    }
  };
  const cancel = (): void => {
    clearTimeout(state.busyTimer);
    clearTimeout(state.quietTimer);
    state.busyTimer = undefined;
    state.quietTimer = undefined;
  };
  return {
    update: (status, phase) => {
      const at = now();
      state.latest = status;
      if (phase === 'busy') {
        // Queued then running is one wait. A burst's run that's slow still shows "Running…".
        clearTimeout(state.quietTimer);
        state.quietTimer = undefined;
        state.busySince ??= at;
        state.busyTimer ??= setTimeout(showLatest, Math.max(0, BUSY_DELAY_MS - (at - state.busySince)));
        return;
      }
      const startedAt = state.busySince;
      state.busySince = undefined;
      cancel();
      if (phase !== 'finished') {
        show(status);
        return;
      }
      const isInBurst =
        startedAt !== undefined &&
        state.lastFinishedAt !== undefined &&
        startedAt - state.lastFinishedAt < QUIET_MS;
      state.lastFinishedAt = at;
      if (isInBurst) {
        state.quietTimer = setTimeout(showLatest, QUIET_MS);
        return;
      }
      show(status);
    },
    dispose: cancel
  };
}
