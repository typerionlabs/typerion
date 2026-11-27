import {afterEach, beforeEach, expect, test, vi} from 'vitest';

import {BUSY_DELAY_MS, createStatusSettler, QUIET_MS} from '#/statusSettler.ts';

/*
 * Constants.
 */

/** How long one tick of a playing clock takes to run, quicker than either wait. */
const TICK_MS = 5;

/*
 * Tests.
 */

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test('a quick automatic opening keeps its initial status until its result', () => {
  const {shown, settler} = setUp();

  settler.update('Running…', 'opening');
  vi.advanceTimersByTime(TICK_MS);
  settler.update('Ran in 5 ms', 'finished');

  expect(shown).toEqual(['Ran in 5 ms']);
});

test('an automatic opening past the wait shows progress', () => {
  const {shown, settler} = setUp();

  settler.update('Running…', 'opening');
  vi.advanceTimersByTime(BUSY_DELAY_MS);

  expect(shown).toEqual(['Running…']);
});

test('a pressed run replaces the previous timing before any delay', () => {
  const {shown, settler} = setUp();
  settler.update('Ran in 12 ms', 'finished');
  settler.update('Running…', 'busy');

  expect(shown.at(-1)).toBe('Running…');
});

test('a control burst keeps running visible until its last timing settles', () => {
  const {shown, settler} = setUp();
  settler.update('Running…', 'busy');
  settler.update('Ran in 12 ms', 'finished');

  for (const milliseconds of [4, 3, 6]) {
    vi.advanceTimersByTime(TICK_MS);
    settler.update('Running…', 'busy');
    vi.advanceTimersByTime(TICK_MS);
    settler.update(`Ran in ${milliseconds} ms`, 'finished');
  }

  expect(shown.at(-1)).toBe('Running…');
  vi.advanceTimersByTime(QUIET_MS);
  expect(shown.at(-1)).toBe('Ran in 6 ms');
});

test('a failure in a burst shows at once', () => {
  const {shown, settler} = setUp();
  settler.update('Ran in 4 ms', 'finished');
  vi.advanceTimersByTime(TICK_MS);

  settler.update('Running…', 'busy');
  settler.update('Failed', 'other');

  expect(shown.at(-1)).toBe('Failed');
  vi.advanceTimersByTime(QUIET_MS);
  expect(shown.at(-1)).toBe('Failed');
});

/*
 * Helpers.
 */

/** A settler on the fake clock, and everything it has shown. */
function setUp() {
  const shown: string[] = [];
  const settler = createStatusSettler<string>(
    status => shown.push(status),
    () => Date.now()
  );
  return {shown, settler};
}
