/*
 * An automatic first run keeps the initial status through a quick load, so opening a notebook does not
 * flash a wider word through its header. Completion shows with the result it describes.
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
  } = {
    latest: undefined,
    busyTimer: undefined,
    busySince: undefined
  };
  const showLatest = (): void => {
    state.busyTimer = undefined;
    if (state.latest !== undefined) {
      show(state.latest);
    }
  };
  const cancel = (): void => {
    clearTimeout(state.busyTimer);
    state.busyTimer = undefined;
  };
  /** @sideEffect Publishes progress and schedules deferred opening feedback. */
  const showProgress = (status: Status, phase: 'busy' | 'opening', at: number): void => {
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
      state.busySince = undefined;
      cancel();
      show(status);
    },
    dispose: cancel
  };
}
