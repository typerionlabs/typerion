import {describe, expect, test} from 'vite-plus/test';

import {CONTROLS, readDay, toInstant} from '#/sandbox/controls.ts';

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
});

describe('CONTROLS', () => {
  test.each([
    [
      () => CONTROLS.slider({min: 0, max: 10, value: 11}),
      "slider's value, 11, is outside its range, 0 to 10."
    ],
    [() => CONTROLS.slider({min: 0, max: 10, value: [8, 2]}), "slider's pair goes low then high"],
    [
      () => CONTROLS.choice({options: ['a', 'b'], value: 'c'}),
      'choice\'s value, "c", isn\'t one of its options'
    ],
    [
      () => CONTROLS.date({value: '2026-10-29', max: '2026-10-01'}),
      "date's value, 2026-10-29, is after its max, 2026-10-01."
    ]
  ])('says what is wrong with a control its options can not make', (make, message) => {
    expect(make).toThrow(message);
  });

  test('gives a multiselect its picks in the options order', () => {
    expect(CONTROLS.multiselect({options: ['a', 'b', 'c'], value: ['c', 'a']}).get()).toEqual(['a', 'c']);
  });
});
