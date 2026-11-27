/*
 * A pressed run replaces the previous status at once. An automatic first run keeps the initial status
 * through a quick load, so opening a notebook does not flash a wider word through its header. Repeated
 * completion timings settle only after the runs stop.
 */

/*
 * Types.
 */

/** An automatic first run, active execution, a clean completion, or a state shown without waiting. */
export type StatusPhase = 'opening' | 'busy' | 'finished' | 'other';

export type StatusSettler<Status> = {
  /** @sideEffect Shows `status` now or later, and replaces whatever it was going to show. */
  readonly update: (status: Status, phase: StatusPhase) => void;
  /** @sideEffect Cancels anything waiting to show. */
  readonly dispose: () => void;
};

/*
 * Constants.
 */

/** An automatic first run waits before showing progress to keep a quick opening still. */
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
  /** @sideEffect Publishes progress and schedules deferred opening feedback. */
  const showProgress = (status: Status, phase: 'busy' | 'opening', at: number): void => {
    clearTimeout(state.quietTimer);
    state.quietTimer = undefined;
    state.busySince ??= at;
    if (phase === 'busy') {
      clearTimeout(state.busyTimer);
      state.busyTimer = undefined;
      show(status);
      return;
    }
    state.busyTimer ??= setTimeout(showLatest, Math.max(0, BUSY_DELAY_MS - (at - state.busySince)));
  };
  return {
    update: (status, phase) => {
      const at = now();
      state.latest = status;
      if (phase === 'busy' || phase === 'opening') {
        showProgress(status, phase, at);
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
