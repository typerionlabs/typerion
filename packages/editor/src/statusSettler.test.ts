import {afterEach, beforeEach, expect, test, vi} from 'vitest';

import {BUSY_DELAY_MS, createStatusSettler} from '#/statusSettler.ts';

/*
 * Constants.
 */

/** How long one tick of a playing clock takes to run, quicker than the opening wait. */
const TICK_MS = 5;
const SLOW_RUN_MS = 1500;
const QUIET_MS = 500;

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

test('a quick control burst holds its completion without busy words or intermediate timings', () => {
  const {shown, settler} = setUp();
  settler.update('Ran in 12 ms', 'finished');

  for (const milliseconds of [4, 3, 6]) {
    vi.advanceTimersByTime(TICK_MS);
    settler.update('Running…', 'rerun');
    expect(shown).toEqual(['Ran in 12 ms']);
    vi.advanceTimersByTime(TICK_MS);
    settler.update(`Ran in ${milliseconds} ms`, 'finished');
    expect(shown).toEqual(['Ran in 12 ms']);
  }

  vi.advanceTimersByTime(QUIET_MS - 1);
  expect(shown).toEqual(['Ran in 12 ms']);
  vi.advanceTimersByTime(1);
  expect(shown).toEqual(['Ran in 12 ms', 'Ran in 6 ms']);
});

test('a slow run interrupts settling from the press and finishes without a quiet delay', () => {
  const {shown, settler} = setUp();
  settler.update('Ran in 12 ms', 'finished');
  settler.update('Running…', 'rerun');
  vi.advanceTimersByTime(TICK_MS);
  settler.update('Ran in 5 ms', 'finished');
  expect(shown.at(-1)).toBe('Ran in 12 ms');

  for (const milliseconds of [SLOW_RUN_MS, SLOW_RUN_MS + TICK_MS]) {
    settler.update('Running…', 'busy');
    expect(shown.at(-1)).toBe('Running…');
    vi.advanceTimersByTime(milliseconds - 1);
    expect(shown.at(-1)).toBe('Running…');
    vi.advanceTimersByTime(1);
    settler.update(`Ran in ${milliseconds} ms`, 'finished');
    expect(shown.at(-1)).toBe(`Ran in ${milliseconds} ms`);
    vi.advanceTimersByTime(QUIET_MS);
    expect(shown.at(-1)).toBe(`Ran in ${milliseconds} ms`);
  }
});

test('a previously quick rerun that slows down shows progress and clears it on completion', () => {
  const {shown, settler} = setUp();
  settler.update('Ran in 12 ms', 'finished');
  settler.update('Running…', 'rerun');
  vi.advanceTimersByTime(BUSY_DELAY_MS - 1);
  expect(shown.at(-1)).toBe('Ran in 12 ms');
  vi.advanceTimersByTime(1);
  expect(shown.at(-1)).toBe('Running…');
  vi.advanceTimersByTime(SLOW_RUN_MS);
  settler.update('Ran in 1800 ms', 'finished');
  expect(shown.at(-1)).toBe('Ran in 1800 ms');
});

test('a failure in a burst shows at once', () => {
  const {shown, settler} = setUp();
  settler.update('Ran in 4 ms', 'finished');
  vi.advanceTimersByTime(TICK_MS);

  settler.update('Running…', 'busy');
  settler.update('Failed', 'other');

  expect(shown.at(-1)).toBe('Failed');
  vi.advanceTimersByTime(BUSY_DELAY_MS);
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
