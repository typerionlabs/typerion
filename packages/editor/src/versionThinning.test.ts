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

/*
 * Tests.
 */

test('a history below the cap retains every admitted state without mutation', () => {
  const versions = Object.freeze(
    Array.from({length: MAX_NOTEBOOK_VERSIONS}, (_, index) => version(index, NOW))
  );
  expect(thinNotebookVersions(versions)).toBe(versions);
});

test('overflow preserves the newest eight and the oldest, thinning dense hourly captures', () => {
  const versions = Array.from({length: 40}, (_, index) => version(index, NOW + index));
  const kept = thinNotebookVersions(versions);
  expect(kept.map(entry => entry.id)).toEqual(['0', '31', '32', '33', '34', '35', '36', '37', '38', '39']);
  expect(versions.map(entry => entry.id)).toEqual(Array.from({length: 40}, (_, index) => String(index)));
});

test('sparse history uses UTC hour, day and Monday week buckets, keeping the latest representative', () => {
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
  expect(kept.slice(0, 4).map(entry => entry.id)).toEqual(['0', '2', '4', '6']);
  expect(kept.slice(-8)).toEqual(dense.slice(-8));
});

test('more distinct weekly buckets than slots drops older representatives before the oldest anchor', () => {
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
