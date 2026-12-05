import {MAX_MESSAGES_PER_SECOND} from '#/createRuntimeHost.ts';

const SECOND_MS = 1000;

/** @sideEffect Charges one message to the frame's current rate window. */
export function checkIsWithinFrameRate(state: {windowStart: number; messages: number}): boolean {
  const now = performance.now();
  if (now - state.windowStart >= SECOND_MS) {
    state.windowStart = now;
    state.messages = 0;
  }
  state.messages += 1;
  return state.messages <= MAX_MESSAGES_PER_SECOND;
}
