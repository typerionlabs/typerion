import {describe, expect, test} from 'vite-plus/test';

import {formatWallClock, readDay, toDate, toDay, toInstant} from '#/lib/calendar.ts';

/*
 * Tests.
 */

describe('toInstant', () => {
  test('reads a time on the clock in its zone, on either side of a change of offset', () => {
    expect(toInstant('2026-07-01T09:00', 'Europe/London').toISOString()).toBe('2026-07-01T08:00:00.000Z');
    expect(toInstant('2026-12-01T09:00', 'Europe/London').toISOString()).toBe('2026-12-01T09:00:00.000Z');
  });

  test.each([
    // London's clocks go back from 02:00 to 01:00 on 25 October 2026.
    ['2026-10-25T01:30', 'Europe/London', '2026-10-25T00:30:00.000Z'],
    // Sydney's go back from 03:00 to 02:00 on 5 April 2026.
    ['2026-04-05T02:30', 'Australia/Sydney', '2026-04-04T15:30:00.000Z'],
    // New York's go back from 02:00 to 01:00 on 1 November 2026.
    ['2026-11-01T01:30', 'America/New_York', '2026-11-01T05:30:00.000Z']
  ])('reads %s, which %s shows twice, as its earlier instant', (wallClock, timeZone, instant) => {
    expect(toInstant(wallClock, timeZone).toISOString()).toBe(instant);
  });

  test('moves a time the clock skips on by the gap', () => {
    // London's clocks jump from 01:00 to 02:00 on 29 March 2026.
    expect(toInstant('2026-03-29T01:30', 'Europe/London').toISOString()).toBe('2026-03-29T01:30:00.000Z');
  });
});

describe('readDay', () => {
  test('keeps a midnight UTC as its day, and rejects a day that does not exist', () => {
    expect(readDay('value', new Date('2026-10-29'))).toBe('2026-10-29');
    expect(() => readDay('value', '2026-02-30')).toThrow("date's value must be a date");
  });

  test.each([
    ['year 10000', new Date(Date.UTC(10_000, 0, 1))],
    ['year -1', new Date('-000001-06-01T05:00:00Z')]
  ])('refuses a day in %s, which no ISO day writes', (_name, instant) => {
    expect(() => readDay('value', instant, 'America/New_York')).toThrow('A date holds a year from 0 to 9999');
  });

  test('reads 1 BC as year 0, as an ISO day writes it', () => {
    expect(readDay('value', new Date('0000-06-01T12:00:00Z'), 'UTC')).toBe('0000-06-01');
  });
});

describe('toDay', () => {
  test.each([
    // Midnight on 29 October in Tokyo, ahead of UTC, is still the 28th in UTC.
    ['Asia/Tokyo', '2026-10-28T15:00:00.000Z'],
    // Late on 29 October in Los Angeles, behind UTC, is already the 30th in UTC.
    ['America/Los_Angeles', '2026-10-30T06:00:00.000Z']
  ])('gives the day the reader in %s sees, at midnight UTC', (zone, instant) => {
    expect(toDay(new Date(instant), zone).toISOString()).toBe('2026-10-29T00:00:00.000Z');
  });
});

describe('formatWallClock', () => {
  test('writes an early year in four digits, and reads it back as that year', () => {
    expect(formatWallClock(toInstant('0999-03-01T09:00', 'UTC'), 'UTC')).toBe('0999-03-01T09:00');
    expect(toDate('0050-02-28').toISOString()).toBe('0050-02-28T00:00:00.000Z');
  });
});
