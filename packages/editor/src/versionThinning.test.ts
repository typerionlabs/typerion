import fc from 'fast-check';
import {describe, expect, test} from 'vitest';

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
const LIMITS = [25, 50];

/*
 * Tests.
 */

describe.each(LIMITS)('a %i-version cap', limit => {
  const thin = (versions: readonly NotebookVersion[]) => thinNotebookVersions(versions, {limit});
  const cases = [
    {name: 'exactly at the cap', count: limit, step: 1, expected: limit},
    {name: 'one over in one hour', count: limit + 1, step: 1, expected: limit},
    {name: 'all in one hour', count: limit + 15, step: 1, expected: limit},
    {name: 'two working days of automatic captures', count: 96, step: undefined, expected: undefined}
  ];
  test.each(cases)('$name preserves the dense tail and oldest within the cap', ({count, step, expected}) => {
    const versions = Object.freeze(
      Array.from({length: count}, (_, index) =>
        version(index, step === undefined ? computeWorkingCaptureTime(index) : NOW + index * step)
      )
    );
    const kept = thin(versions);
    expect(kept.length).toBeLessThanOrEqual(limit);
    if (expected !== undefined) {
      expect(kept).toHaveLength(expected);
    }
    expect(kept[0]).toBe(versions[0]);
    expect(kept.slice(-8)).toEqual(versions.slice(-8));
    expect(thin(kept)).toEqual(kept);
    expect(versions).toHaveLength(count);
  });

  test.each(['automatic', 'before-revert', 'conflict', 'other-writer'] as const)(
    'the newest own-work %s capture survives other-writer captures past the cap',
    reason => {
      const own = {...version(0, NOW), reason, isOwnWork: true};
      const kept = Array.from({length: limit + 5}, (_, index) => index).reduce<readonly NotebookVersion[]>(
        (history, index) =>
          thin([
            ...history,
            {...version(index + 1, NOW + index + 1), reason: 'other-writer', isOwnWork: false}
          ]),
        [own]
      );
      expect(kept).toHaveLength(limit);
      expect(kept).toContain(own);
      expect(kept.filter(entry => !entry.isOwnWork)).toHaveLength(limit - 1);
      expect(kept.slice(-8).map(entry => entry.id)).toEqual(
        Array.from({length: 8}, (_, index) => String(limit - 2 + index))
      );
    }
  );

  test('without own work there is no pin or start-of-burst anchor', () => {
    const versions = Array.from({length: limit + 6}, (_, index) => ({
      ...version(index, NOW + index),
      reason: 'other-writer' as const,
      isOwnWork: false
    }));
    const kept = thin(versions);
    expect(kept).toEqual([versions[0], ...versions.slice(-(limit - 1))]);
  });

  test('a newer own-work capture moves the pin without displacing the head or restored source', () => {
    const versions: NotebookVersion[] = Array.from({length: limit + 15}, (_, index) => ({
      ...version(index, NOW + index),
      reason: 'other-writer' as const,
      isOwnWork: false
    }));
    const former = {...versions[1], reason: 'automatic' as const, isOwnWork: true};
    const current = {...versions[2], reason: 'conflict' as const, isOwnWork: true};
    const restored = {...versions.at(-1)!, reason: 'revert' as const};
    versions[1] = former;
    versions[2] = current;
    versions[versions.length - 1] = restored;
    const kept = thin(versions);
    expect(kept).toHaveLength(limit);
    expect(kept).not.toContain(former);
    expect(kept).toContain(current);
    expect(kept.at(-1)).toBe(restored);
  });

  test('two working days cannot crowd daily and weekly ranges out with hourly representatives', () => {
    const older = [40 * DAY_MS, 22 * DAY_MS, 15 * DAY_MS, 6 * DAY_MS, 4 * DAY_MS, 2 * DAY_MS].map(
      (age, index) => version(index, NOW - age)
    );
    const kept = Array.from({length: 96}, (_, index) => index).reduce<readonly NotebookVersion[]>(
      (history, index) => thin([...history, version(index + older.length, computeWorkingCaptureTime(index))]),
      older
    );
    expect(kept.some(entry => entry.id === '1')).toBe(true);
    expect(kept.some(entry => entry.id === '3')).toBe(true);
    expect(kept.length).toBeLessThanOrEqual(limit);
  });

  test('a full day of hourly candidates cannot consume the daily and weekly reservations', () => {
    const weeklyCount = limit === 25 ? 6 : 30;
    const weekly = Array.from({length: weeklyCount}, (_, index) =>
      version(index, NOW - (weeklyCount + 1 - index) * WEEK_MS)
    );
    const daily = Array.from({length: 5}, (_, index) =>
      version(index + weeklyCount, NOW - (6 - index) * DAY_MS)
    );
    const hourly = Array.from({length: 24}, (_, index) =>
      version(index + weeklyCount + 5, NOW - (24 - index) * HOUR_MS + HOUR_MS / 2)
    );
    const dense = Array.from({length: 8}, (_, index) => version(index + weeklyCount + 29, NOW + index));
    const kept = thin([...weekly, ...daily, ...hourly, ...dense]);
    expect(kept).toHaveLength(limit);
    expect(kept.filter(entry => daily.includes(entry))).toHaveLength(limit === 25 ? 4 : 5);
    expect(kept.filter(entry => weekly.includes(entry))).toHaveLength(limit === 25 ? 5 : 13);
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
    const dense = Array.from({length: limit}, (_, index) => version(index + older.length, NOW + index));
    const kept = thin([...older, ...dense]);
    expect(kept.filter(entry => ['0', '2', '4', '6'].includes(entry.id)).map(entry => entry.id)).toEqual([
      '0',
      '2',
      '4',
      '6'
    ]);
    expect(kept.slice(-8)).toEqual(dense.slice(-8));
  });

  test('weekly overflow drops older representatives before the oldest anchor', () => {
    const versions = Array.from({length: limit * 2}, (_, index) =>
      version(index, NOW - (limit * 2 - index) * WEEK_MS)
    );
    const kept = thin(versions);
    expect(kept).toHaveLength(limit);
    expect(kept[0]).toBe(versions[0]);
    expect(kept.slice(1)).toEqual(versions.slice(-(limit - 1)));
    expect(thin(kept)).toEqual(kept);
  });
});

test('omitting the limit preserves the 25-version policy', () => {
  const versions = Array.from({length: 90}, (_, index) => version(index, computeWorkingCaptureTime(index)));
  expect(thinNotebookVersions(versions)).toEqual(thinNotebookVersions(versions, {limit: 25}));
  expect(MAX_NOTEBOOK_VERSIONS).toBe(25);
});

test.each([NaN, Infinity, 9, 0, -1, 25.5, Number.MAX_SAFE_INTEGER + 1])(
  'rejects an invalid limit of %s even for empty history',
  limit => {
    expect(() => thinNotebookVersions([], {limit})).toThrow(RangeError);
  }
);

test('the minimum cap cannot overflow its pins with daily and weekly reservations', () => {
  const versions = Array.from({length: 70}, (_, index) => ({
    ...version(index, NOW - (70 - index) * DAY_MS),
    isOwnWork: index === 3
  }));
  const kept = thinNotebookVersions(versions, {limit: 10});
  expect(kept).toEqual([versions[0], versions[3], ...versions.slice(-8)]);
});

test('thinning at 50 then 25 equals thinning at 25, including skewed clocks and provenance', () => {
  fc.assert(
    fc.property(
      fc.array(
        fc.record({
          capturedAt: fc.integer({min: NOW - 200 * DAY_MS, max: NOW + DAY_MS}),
          isOwnWork: fc.option(fc.boolean(), {nil: undefined}),
          reason: fc.constantFrom('automatic', 'before-revert', 'revert', 'conflict', 'other-writer')
        }),
        {minLength: 26, maxLength: 250}
      ),
      entries => {
        const versions: NotebookVersion[] = entries.map((entry, index) => ({
          ...entry,
          id: String(index)
        }));
        expect(thinNotebookVersions(thinNotebookVersions(versions, {limit: 50}), {limit: 25})).toEqual(
          thinNotebookVersions(versions, {limit: 25})
        );
      }
    ),
    {seed: 89, numRuns: 1_000}
  );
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
