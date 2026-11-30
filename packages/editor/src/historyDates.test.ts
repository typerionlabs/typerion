import {expect, test} from 'vitest';

import {capitalizeHistoryHeading, createHistoryDates} from '#/historyDates.ts';
import type {NotebookVersion} from '#/types/host.ts';

/*
 * Constants.
 */

const NOW = Date.parse('2026-11-29T14:07:00Z');
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const LOCALES = ['en-US', 'de-DE', 'en-GB', 'ja-JP'];

/*
 * Tests.
 */

for (const locale of LOCALES) {
  test(`${locale} formats recent, yesterday and old versions through Intl`, () => {
    const dates = createHistoryDates(NOW, locale, 'UTC');
    const relative = new Intl.RelativeTimeFormat(locale, {numeric: 'auto'});
    expect(dates.row(NOW - 5 * MINUTE_MS).age).toBe(relative.format(-5, 'minute'));
    expect(dates.row(NOW - DAY_MS).age).toBe(relative.format(-1, 'day'));
    expect(dates.row(NOW - 7 * DAY_MS).age).toBe(
      new Intl.DateTimeFormat(locale, {dateStyle: 'medium', timeZone: 'UTC'}).format(NOW - 7 * DAY_MS)
    );
    expect(dates.row(NOW).exact).toBe(
      new Intl.DateTimeFormat(locale, {dateStyle: 'full', timeStyle: 'long', timeZone: 'UTC'}).format(NOW)
    );
    expect(dates.row(NOW).datetime).toBe('2026-11-29T14:07:00.000Z');
  });
}

test('calendar days cross a 23-hour day and follow the reader time zone', () => {
  const now = Date.parse('2026-03-09T04:30:00Z');
  const previous = Date.parse('2026-03-08T05:30:00Z');
  expect(createHistoryDates(now, 'en-US', 'America/New_York').row(previous).age).toBe('yesterday');
  expect(
    createHistoryDates(NOW, 'en-US', 'Pacific/Honolulu').row(Date.parse('2026-11-29T09:00:00Z')).age
  ).toBe('yesterday');
});

test('grouping preserves admission order even when clocks go backwards', () => {
  const versions: readonly NotebookVersion[] = [
    {id: '1', capturedAt: NOW - DAY_MS, reason: 'automatic'},
    {id: '2', capturedAt: NOW, reason: 'automatic'},
    {id: '3', capturedAt: NOW - DAY_MS, reason: 'revert'}
  ];
  const groups = createHistoryDates(NOW, 'en-US', 'UTC').groups(versions);
  expect(groups.map(group => group.versions.map(version => version.id))).toEqual([['3'], ['2'], ['1']]);
});

test('same-day rows group newest first and future clocks use an absolute date', () => {
  const dates = createHistoryDates(NOW, 'en-US', 'UTC');
  expect(
    dates
      .groups([
        {id: '1', capturedAt: NOW - MINUTE_MS, reason: 'automatic'},
        {id: '2', capturedAt: NOW, reason: 'automatic'}
      ])[0]
      ?.versions.map(version => version.id)
  ).toEqual(['2', '1']);
  expect(dates.row(NOW + DAY_MS).age).toBe('Nov 30, 2026');
});

test('day headings are sentence case while relative row text keeps its formatter casing', () => {
  const dates = createHistoryDates(NOW, 'en-US', 'UTC');
  expect(
    dates
      .groups([
        {id: '1', capturedAt: NOW - DAY_MS, reason: 'automatic'},
        {id: '2', capturedAt: NOW, reason: 'automatic'}
      ])
      .map(group => group.label)
  ).toEqual(['Today', 'Yesterday']);
  expect(dates.row(NOW - DAY_MS).age).toBe('yesterday');
});

test('heading capitalization respects Turkish and leaves a nonletter first grapheme intact', () => {
  expect(capitalizeHistoryHeading('istanbul', 'tr')).toBe('İstanbul');
  expect(capitalizeHistoryHeading('3 gün önce', 'tr')).toBe('3 gün önce');
});
