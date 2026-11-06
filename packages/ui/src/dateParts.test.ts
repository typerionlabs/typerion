import {expect, test} from 'vitest';

import {computeDateParts, computeDateTimeParts, formatZoneName} from '#/dateParts.ts';

/*
 * Tests.
 */

test("a day's parts follow the locale's order", () => {
  expect(computeDateParts('2026-10-26', 'en-US').map(part => part.text)).toEqual([
    '10',
    '/',
    '26',
    '/',
    '2026'
  ]);
  expect(computeDateParts('2026-10-26', 'de-DE').map(part => part.text)).toEqual([
    '26',
    '.',
    '10',
    '.',
    '2026'
  ]);
});

test('a date and time isolates its hour and minute as React Aria does, with plain spaces whatever the engine writes', () => {
  const parts = computeDateTimeParts('2026-10-29T09:00', 'en-US');

  expect(parts.map(part => part.text).join('|')).toBe('10|/|29|/|2026|, |\u2066|9|:|00|\u2069| |AM');
});

test('a zone is named by its city', () => {
  expect(formatZoneName('America/Los_Angeles')).toBe('Los Angeles');
  expect(formatZoneName('UTC')).toBe('UTC');
});
