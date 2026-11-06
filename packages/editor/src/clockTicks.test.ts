import type {ControlDescriptor, RuntimeHost} from '@typerionlabs/runtime';
import {afterEach, expect, test, vi} from 'vitest';

import {checkIsClockPlaying, startTicking} from '#/clockTicks.ts';
import {IDLE_RUN, NO_RUN} from '#/runStates.ts';

/*
 * Constants.
 */

const PLAYING: ControlDescriptor = {kind: 'play', id: 0, label: undefined, isPlaying: true};

const RUN = {
  ...NO_RUN,
  cells: new Map([['clock', {...IDLE_RUN, status: 'finished' as const, controls: [PLAYING]}]])
};

/*
 * Tests.
 */

afterEach(() => {
  vi.useRealTimers();
});

test('a playing clock ticks only while its cell is on screen, which every cell is before the first look', () => {
  expect(checkIsClockPlaying(RUN, undefined)).toBe(true);
  expect(checkIsClockPlaying(RUN, new Set(['clock']))).toBe(true);
  expect(checkIsClockPlaying(RUN, new Set(['other']))).toBe(false);
});

test("a failed cell's clock doesn't keep ticking", () => {
  const failed = {
    ...NO_RUN,
    cells: new Map([['clock', {...IDLE_RUN, status: 'failed' as const, controls: [PLAYING]}]])
  };

  expect(checkIsClockPlaying(failed, undefined)).toBe(false);
});

test('ticking stops once it is stopped', () => {
  vi.useFakeTimers({toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance']});
  const tick = vi.fn();
  const stop = startTicking({tick} as unknown as RuntimeHost);
  vi.advanceTimersByTime(100);
  const ticked = tick.mock.calls.length;

  stop();
  vi.advanceTimersByTime(100);

  expect(ticked).toBeGreaterThan(0);
  expect(tick).toHaveBeenCalledTimes(ticked);
});
