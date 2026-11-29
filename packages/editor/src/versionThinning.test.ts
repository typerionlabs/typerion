import {expect, test} from 'vitest';

import type {NotebookVersion} from '#/types/host.ts';
import {MAX_NOTEBOOK_VERSIONS, thinNotebookVersions} from '#/versionThinning.ts';

/*
 * Constants.
 */

const HOUR_MS = 60 * 60 * 1_000;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
const NOW = Date.UTC(2026, 10, 29, 12);
const CAPTURES_PER_WORKING_DAY = 48;
const AUTOMATIC_INTERVAL_MS = HOUR_MS / 6;
const CASES = [
  {name: 'exactly 25', count: 25, step: 1, expected: 25},
  {name: '26 in one hour', count: 26, step: 1, expected: 25},
  {name: 'all in one hour', count: 40, step: 1, expected: 25},
  {name: 'two working days of automatic captures', count: 96, step: undefined, expected: undefined}
];

/*
 * Tests.
 */

test.each(CASES)('$name preserves the dense tail and oldest within the cap', ({count, step, expected}) => {
  const versions = Object.freeze(
    Array.from({length: count}, (_, index) =>
      version(index, step === undefined ? computeWorkingCaptureTime(index) : NOW + index * step)
    )
  );
  const kept = thinNotebookVersions(versions);
  expect(kept.length).toBeLessThanOrEqual(MAX_NOTEBOOK_VERSIONS);
  if (expected !== undefined) {
    expect(kept).toHaveLength(expected);
  }
  expect(kept[0]).toBe(versions[0]);
  expect(kept.slice(-8)).toEqual(versions.slice(-8));
  expect(thinNotebookVersions(kept)).toEqual(kept);
  expect(versions).toHaveLength(count);
});

test.each(['automatic', 'before-revert', 'conflict', 'other-writer'] as const)(
  'the newest own-work %s capture survives 30 other-writer captures',
  reason => {
    const own = {...version(0, NOW), reason, isOwnWork: true};
    const kept = Array.from({length: 30}, (_, index) => index).reduce<readonly NotebookVersion[]>(
      (history, index) =>
        thinNotebookVersions([
          ...history,
          {...version(index + 1, NOW + index + 1), reason: 'other-writer', isOwnWork: false}
        ]),
      [own]
    );
    expect(kept).toHaveLength(MAX_NOTEBOOK_VERSIONS);
    expect(kept).toContain(own);
    expect(kept.filter(entry => !entry.isOwnWork)).toHaveLength(24);
    expect(kept.slice(-8).map(entry => entry.id)).toEqual(['23', '24', '25', '26', '27', '28', '29', '30']);
  }
);

test('without own work there is no pin or start-of-burst anchor', () => {
  const versions = Array.from({length: 31}, (_, index) => ({
    ...version(index, NOW + index),
    reason: 'other-writer' as const,
    isOwnWork: false
  }));
  const kept = thinNotebookVersions(versions);
  expect(kept).toEqual([versions[0], ...versions.slice(-24)]);
});

test('a newer own-work capture moves the pin without displacing the head or restored source', () => {
  const versions: NotebookVersion[] = Array.from({length: 40}, (_, index) => ({
    ...version(index, NOW + index),
    reason: 'other-writer' as const,
    isOwnWork: false
  }));
  const former = {...versions[1], reason: 'automatic' as const, isOwnWork: true};
  const current = {...versions[2], reason: 'conflict' as const, isOwnWork: true};
  const restored = {...versions[39], reason: 'revert' as const};
  versions[1] = former;
  versions[2] = current;
  versions[39] = restored;
  const kept = thinNotebookVersions(versions);
  expect(kept).toHaveLength(MAX_NOTEBOOK_VERSIONS);
  expect(kept).not.toContain(former);
  expect(kept).toContain(current);
  expect(kept.at(-1)).toBe(restored);
});

test('two working days cannot crowd daily and weekly ranges out with hourly representatives', () => {
  const older = [40 * DAY_MS, 22 * DAY_MS, 15 * DAY_MS, 6 * DAY_MS, 4 * DAY_MS, 2 * DAY_MS].map(
    (age, index) => version(index, NOW - age)
  );
  const kept = Array.from({length: 96}, (_, index) => index).reduce<readonly NotebookVersion[]>(
    (history, index) =>
      thinNotebookVersions([...history, version(index + older.length, computeWorkingCaptureTime(index))]),
    older
  );
  expect(kept.some(entry => entry.id === '1')).toBe(true);
  expect(kept.some(entry => entry.id === '3')).toBe(true);
  expect(kept.length).toBeLessThanOrEqual(MAX_NOTEBOOK_VERSIONS);
});

test('a full day of hourly candidates cannot consume the daily and weekly reservations', () => {
  const weekly = Array.from({length: 6}, (_, index) => version(index, NOW - (7 - index) * WEEK_MS));
  const daily = Array.from({length: 5}, (_, index) => version(index + 6, NOW - (6 - index) * DAY_MS));
  const hourly = Array.from({length: 24}, (_, index) =>
    version(index + 11, NOW - (24 - index) * HOUR_MS + HOUR_MS / 2)
  );
  const dense = Array.from({length: 8}, (_, index) => version(index + 35, NOW + index));
  const kept = thinNotebookVersions([...weekly, ...daily, ...hourly, ...dense]);
  expect(kept).toHaveLength(MAX_NOTEBOOK_VERSIONS);
  expect(kept.filter(entry => daily.includes(entry))).toHaveLength(4);
  expect(kept.filter(entry => weekly.includes(entry))).toHaveLength(5);
  expect(kept.slice(-8)).toEqual(dense);
});

test('sparse history keeps latest UTC hour, day and Monday week representatives', () => {
  const ages = [
    40 * DAY_MS,
    22 * DAY_MS,
    22 * DAY_MS - HOUR_MS,
    5 * DAY_MS,
    5 * DAY_MS - HOUR_MS,
    2 * HOUR_MS,
    2 * HOUR_MS - 1
  ];
  const older = ages.map((age, index) => version(index, NOW - age));
  const dense = Array.from({length: 25}, (_, index) => version(index + older.length, NOW + index));
  const kept = thinNotebookVersions([...older, ...dense]);
  expect(kept.filter(entry => ['0', '2', '4', '6'].includes(entry.id)).map(entry => entry.id)).toEqual([
    '0',
    '2',
    '4',
    '6'
  ]);
  expect(kept.slice(-8)).toEqual(dense.slice(-8));
});

test('weekly overflow drops older representatives before the oldest anchor', () => {
  const versions = Array.from({length: 50}, (_, index) => version(index, NOW - (50 - index) * WEEK_MS));
  const kept = thinNotebookVersions(versions);
  expect(kept).toHaveLength(MAX_NOTEBOOK_VERSIONS);
  expect(kept[0]).toBe(versions[0]);
  expect(kept.slice(1)).toEqual(versions.slice(-24));
  expect(thinNotebookVersions(kept)).toEqual(kept);
});

/*
 * Helpers.
 */

function version(index: number, capturedAt: number): NotebookVersion {
  return {id: String(index), capturedAt, reason: 'automatic'};
}

function computeWorkingCaptureTime(index: number): number {
  return (
    NOW +
    Math.floor(index / CAPTURES_PER_WORKING_DAY) * DAY_MS +
    (index % CAPTURES_PER_WORKING_DAY) * AUTOMATIC_INTERVAL_MS
  );
}
