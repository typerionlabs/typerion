/*
 * Explicit runs and reruns of slow cells show progress immediately and completion with their result.
 * Fast reactive reruns hold the last completion until 500 ms of quiet, showing progress if a run takes
 * longer than expected and clearing it as soon as that run finishes. Automatic opening stays quiet.
 */

/*
 * Types.
 */

/** `rerun` is reactive execution whose last completed run was quick. */
export type StatusPhase = 'opening' | 'busy' | 'rerun' | 'finished' | 'other';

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

/** Completion timings settle after a control burst stops. */
const QUIET_MS = 500;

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
    busySince: number | undefined;
    quietTimer: ReturnType<typeof setTimeout> | undefined;
    hasCompletion: boolean;
    isHolding: boolean;
  } = {
    latest: undefined,
    busyTimer: undefined,
    busySince: undefined,
    quietTimer: undefined,
    hasCompletion: false,
    isHolding: false
  };
  const showLatest = (): void => {
    state.busyTimer = undefined;
    state.quietTimer = undefined;
    state.isHolding = false;
    if (state.latest !== undefined) {
      show(state.latest);
    }
  };
  const cancel = (): void => {
    clearTimeout(state.busyTimer);
    clearTimeout(state.quietTimer);
    state.quietTimer = undefined;
    state.busyTimer = undefined;
  };
  /** @sideEffect Holds fast reactive feedback and publishes progress for a noticeable wait. */
  const showProgress = (status: Status, phase: 'busy' | 'opening' | 'rerun', at: number): void => {
    clearTimeout(state.quietTimer);
    state.quietTimer = undefined;
    if (state.busySince === undefined) {
      state.isHolding = phase === 'rerun' && state.hasCompletion;
      state.busySince = at;
    }
    if (phase === 'busy' || (phase === 'rerun' && !state.isHolding)) {
      clearTimeout(state.busyTimer);
      state.busyTimer = undefined;
      state.isHolding = false;
      show(status);
      return;
    }
    state.busyTimer ??= setTimeout(showLatest, Math.max(0, BUSY_DELAY_MS - (at - state.busySince)));
  };
  return {
    update: (status, phase) => {
      const at = now();
      state.latest = status;
      if (phase === 'busy' || phase === 'opening' || phase === 'rerun') {
        showProgress(status, phase, at);
        return;
      }
      const shouldSettle = phase === 'finished' && state.isHolding;
      state.isHolding = false;
      state.hasCompletion = phase === 'finished';
      state.busySince = undefined;
      cancel();
      if (shouldSettle) {
        state.quietTimer = setTimeout(showLatest, QUIET_MS);
        return;
      }
      show(status);
    },
    dispose: cancel
  };
}
