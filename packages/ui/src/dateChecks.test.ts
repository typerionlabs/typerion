import {expect, test} from 'vitest';

import {assertBounds, assertDay, assertRangeOrder, assertWallClock, assertZonedClock} from '#/dateChecks.ts';

/*
 * Tests.
 */

test('a day that is not on the calendar is refused', () => {
  expect(() => assertDay('Launch', '2026-02-28')).not.toThrow();
  expect(() => assertDay('Launch', '2028-02-29')).not.toThrow();
  expect(() => assertDay('Launch', '2026-02-29')).toThrow(
    'The date "Launch" needs a real ISO day, such as 2026-10-26, not "2026-02-29".'
  );
  expect(() => assertDay('Launch', '2026-13-01')).toThrow('not "2026-13-01"');
  expect(() => assertDay('Launch', '10/26/2026')).toThrow('not "10/26/2026"');
});

test('a time that is not on the clock is refused', () => {
  expect(() => assertWallClock('Lift-off', '2026-10-29T23:59')).not.toThrow();
  expect(() => assertWallClock('Lift-off', '2026-10-29T25:00')).toThrow(
    'The date and time "Lift-off" needs a real time to the minute, such as 2026-10-29T09:00, not "2026-10-29T25:00".'
  );
  expect(() => assertWallClock('Lift-off', '2026-10-29T09:60')).toThrow('not "2026-10-29T09:60"');
  expect(() => assertWallClock('Lift-off', '2026-02-30T09:00')).toThrow('not "2026-02-30T09:00"');
});

test('bounds are real days, the min no later than the max', () => {
  expect(() => assertBounds('Launch', '2026-10-05', '2026-10-05')).not.toThrow();
  expect(() => assertBounds('Launch', '2026-10-28', '2026-10-05')).toThrow(
    'The date "Launch" has its min, 2026-10-28, after its max, 2026-10-05.'
  );
  expect(() => assertBounds('Launch', undefined, '2026-02-30')).toThrow('not "2026-02-30"');
});

test("a range's end is no earlier than its start", () => {
  expect(() => assertRangeOrder('Week', ['2026-10-18', '2026-10-12'])).toThrow(
    'The dates "Week" end, 2026-10-12, before they start, 2026-10-18.'
  );
});

test('a zone is one the browser knows, and the time is one its clocks show', () => {
  expect(() => assertZonedClock('Lift-off', '2026-11-01T01:30', 'America/Los_Angeles')).not.toThrow();
  expect(() => assertZonedClock('Lift-off', '2026-10-29T09:00', 'Mars/Olympus')).toThrow(
    'The date and time "Lift-off" names "Mars/Olympus", which is no IANA time zone, such as Europe/London.'
  );
  expect(() => assertZonedClock('Lift-off', '2026-03-08T02:30', 'America/Los_Angeles')).toThrow(
    'The date and time "Lift-off" is 2026-03-08T02:30, which never happens in America/Los_Angeles: its clocks skip it.'
  );
});

test('a zone east of UTC, or one that moves by half an hour, skips only the times its clocks jump', () => {
  expect(() => assertZonedClock('Lift-off', '2026-03-29T00:59', 'Europe/London')).not.toThrow();
  expect(() => assertZonedClock('Lift-off', '2026-03-29T01:00', 'Europe/London')).toThrow(
    'its clocks skip it'
  );
  expect(() => assertZonedClock('Lift-off', '2026-03-29T02:00', 'Europe/London')).not.toThrow();
  expect(() => assertZonedClock('Lift-off', '2026-10-04T02:15', 'Australia/Lord_Howe')).toThrow(
    'its clocks skip it'
  );
  expect(() => assertZonedClock('Lift-off', '2026-10-04T02:30', 'Australia/Lord_Howe')).not.toThrow();
  expect(() => assertZonedClock('Lift-off', '2026-10-29T09:00', 'Asia/Kolkata')).not.toThrow();
});
