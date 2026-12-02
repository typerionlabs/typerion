import {expect, test} from 'vitest';

import {capitalizeHistoryLabel, createHistoryDates} from '#/historyDates.ts';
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
  test(`${locale} preserves exact dates and machine-readable instants`, () => {
    const dates = createHistoryDates(NOW, locale, 'UTC');
    expect(dates.row(NOW - 7 * DAY_MS).label).toBe(
      new Intl.DateTimeFormat(locale, {hour: 'numeric', minute: '2-digit', timeZone: 'UTC'}).format(
        NOW - 7 * DAY_MS
      )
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
  const groups = createHistoryDates(now, 'en-US', 'America/New_York').groups([
    {id: '1', capturedAt: previous, reason: 'automatic'}
  ]);
  expect(groups[0]!.label).toBe('Yesterday');
  expect(createHistoryDates(now, 'en-US', 'America/New_York').row(previous).label).toBe('12:30 AM');
  expect(
    createHistoryDates(NOW, 'en-US', 'Pacific/Honolulu').groups([
      {id: '1', capturedAt: Date.parse('2026-11-29T09:00:00Z'), reason: 'automatic'}
    ])[0]!.label
  ).toBe('Yesterday');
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

test('same-day rows group newest first and other days show their clock', () => {
  const dates = createHistoryDates(NOW, 'en-US', 'UTC');
  expect(
    dates
      .groups([
        {id: '1', capturedAt: NOW - MINUTE_MS, reason: 'automatic'},
        {id: '2', capturedAt: NOW, reason: 'automatic'}
      ])[0]
      ?.versions.map(version => version.id)
  ).toEqual(['2', '1']);
  expect(dates.row(NOW + DAY_MS).label).toBe('2:07 PM');
});

test('heading capitalization respects Turkish and leaves a nonletter first grapheme intact', () => {
  expect(capitalizeHistoryLabel('istanbul', 'tr')).toBe('İstanbul');
  expect(capitalizeHistoryLabel('3 gün önce', 'tr')).toBe('3 gün önce');
});

test.each([
  ['en-US', 'This minute', 'Yesterday'],
  ['de-DE', 'In dieser Minute', 'Gestern'],
  ['fr-FR', 'Cette minute-ci', 'Hier'],
  ['tr-TR', 'Bu dakika', 'Dün'],
  ['ja-JP', '1 分以内', '昨日']
])('%s keeps relative labels under Today and clocks under earlier headings', (locale, minute, yesterday) => {
  const dates = createHistoryDates(NOW, locale, 'UTC');
  expect(dates.row(NOW).label).toBe(minute);
  expect(dates.groups([{id: '1', capturedAt: NOW - DAY_MS, reason: 'automatic'}])[0]!.label).toBe(yesterday);
  expect(dates.row(NOW - DAY_MS).label).toBe(
    new Intl.DateTimeFormat(locale, {hour: 'numeric', minute: '2-digit', timeZone: 'UTC'}).format(
      NOW - DAY_MS
    )
  );
});

test('a timestamp minutes ago uses its clock when local midnight puts it in Yesterday', () => {
  const now = Date.parse('2026-03-09T04:05:00Z');
  const dates = createHistoryDates(now, 'en-US', 'America/New_York');
  expect(dates.row(now - 6 * MINUTE_MS).label).toBe('11:59 PM');
  expect(dates.row(now - 4 * MINUTE_MS).label).toBe('4 minutes ago');
});
