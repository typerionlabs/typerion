import {describe, expect, test} from 'vite-plus/test';

import {createLoopCheck, LOOP_STOPPED_MESSAGE} from '#/sandbox/loopCheck.ts';

/*
 * Constants.
 */

const PAST_BUDGET_MS = 5001;

/*
 * Tests.
 */

describe('createLoopCheck', () => {
  test('stops a stretch past the budget, and every call after it until a pause', () => {
    const clock = createFakeClock();
    const check = createLoopCheck(clock);

    check();
    clock.advance(PAST_BUDGET_MS);

    expect(check).toThrow(LOOP_STOPPED_MESSAGE);
    expect(check).toThrow(LOOP_STOPPED_MESSAGE);
  });

  test('a pause starts a new stretch, so a loop that pauses runs on', () => {
    const clock = createFakeClock();
    const check = createLoopCheck(clock);

    check();
    clock.advance(PAST_BUDGET_MS);
    clock.pause();

    expect(check).not.toThrow();
  });
});

/*
 * Helpers.
 */

function createFakeClock() {
  const state = {now: 0, onPause: [] as (() => void)[]};
  return {
    now: () => state.now,
    afterPause: (onPause: () => void) => {
      state.onPause.push(onPause);
    },
    advance: (ms: number) => {
      state.now += ms;
    },
    pause: () => {
      for (const onPause of state.onPause.splice(0)) {
        onPause();
      }
    }
  };
}
