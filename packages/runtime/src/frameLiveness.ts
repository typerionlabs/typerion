/*
 * Constants.
 */

/** Past the compiler's five-second loop budget, allowing time for the frame's next turn. */
export const FRAME_SILENCE_MS = 7000;
export const FRAME_PING_MS = 250;

/**
 * Watches only executing frame-thread bodies. A delayed first timer starts a ping, not a silence.
 * @sideEffect Pings on a timer and reports a silent frame once. `stop` clears the timer.
 */
export function watchFrameLiveness(
  ping: () => void,
  onLost: (names: readonly string[]) => void
): {
  readonly start: (name: string, runId: number) => void;
  readonly end: (name: string, runId: number) => void;
  readonly retain: (checkIsRetained: (name: string, runId: number) => boolean) => void;
  readonly answer: () => void;
  readonly stop: () => void;
} {
  const running = new Map<string, number>();
  const state: {
    timer: ReturnType<typeof setInterval> | undefined;
    unansweredSince: number | undefined;
    isLost: boolean;
  } = {timer: undefined, unansweredSince: undefined, isLost: false};
  const stop = (): void => {
    clearInterval(state.timer);
    document.removeEventListener('visibilitychange', answer);
    state.timer = undefined;
    state.unansweredSince = undefined;
  };
  const answer = (): void => {
    state.unansweredSince = undefined;
  };
  const settle = (): void => {
    if (running.size === 0) {
      stop();
    }
  };
  return {
    start: (name, runId) => {
      if (state.isLost) {
        return;
      }
      running.set(name, runId);
      document.addEventListener('visibilitychange', answer);
      state.timer ??= setInterval(() => {
        if (document.hidden) {
          answer();
          return;
        }
        const now = Date.now();
        if (state.unansweredSince !== undefined && now - state.unansweredSince > FRAME_SILENCE_MS) {
          state.isLost = true;
          stop();
          onLost([...running.keys()]);
          return;
        }
        state.unansweredSince ??= now;
        ping();
      }, FRAME_PING_MS);
    },
    end: (name, runId) => {
      if (running.get(name) === runId) {
        running.delete(name);
      }
      settle();
    },
    retain: checkIsRetained => {
      for (const [name, runId] of running) {
        if (!checkIsRetained(name, runId)) {
          running.delete(name);
        }
      }
      settle();
    },
    answer,
    stop
  };
}
