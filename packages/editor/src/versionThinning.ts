import type {NotebookVersion} from '#/types/host.ts';

/*
 * Constants.
 */

export const MAX_NOTEBOOK_VERSIONS = 25;

const DENSE_VERSION_COUNT = 8;
const OLDER_RANGE_RESERVE = 4;
const HOUR_MS = 60 * 60 * 1_000;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
// The epoch starts on Thursday. This offset makes week buckets start on Monday in UTC.
const WEEK_OFFSET_MS = 3 * DAY_MS;
const OWN_WORK_REASONS: Readonly<Partial<Record<NotebookVersion['reason'], true>>> = {
  automatic: true,
  'before-revert': true
};
const TIME_RANGES = [
  {name: 'hour', size: HOUR_MS, offset: 0},
  {name: 'day', size: DAY_MS, offset: 0},
  {name: 'week', size: WEEK_MS, offset: WEEK_OFFSET_MS}
] as const;

/*
 * Helpers.
 */

/** Oldest first in and out. The latest captured own work stays within the supplied cap. */
export function thinNotebookVersions(
  versions: readonly NotebookVersion[],
  {limit = MAX_NOTEBOOK_VERSIONS}: {readonly limit?: number} = {}
): readonly NotebookVersion[] {
  if (!Number.isSafeInteger(limit) || limit < DENSE_VERSION_COUNT + 2) {
    throw new RangeError('The notebook version limit must be a safe integer of at least 10.');
  }
  if (versions.length <= limit) {
    return versions;
  }
  const newest = versions.at(-1)!;
  const denseStart = versions.length - DENSE_VERSION_COUNT;
  const own = versions.findLast(version => version.isOwnWork ?? OWN_WORK_REASONS[version.reason]);
  const kept = new Set([versions[0], ...versions.slice(denseStart)]);
  if (own !== undefined) {
    kept.add(own);
  }
  const buckets = new Map<
    string,
    {version: NotebookVersion; range: 'hour' | 'day' | 'week'; index: number}
  >();
  for (const [index, version] of versions.slice(1, denseStart).entries()) {
    const age = newest.capturedAt - version.capturedAt;
    const range = TIME_RANGES[Number(age >= DAY_MS) + Number(age >= WEEK_MS)];
    const key = `${range.name}:${Math.floor((version.capturedAt + range.offset) / range.size)}`;
    buckets.set(key, {version, range: range.name, index});
  }
  const representatives = [...buckets.values()].toSorted((first, second) => second.index - first.index);
  const reserved = (['day', 'week'] as const).flatMap(range =>
    representatives.filter(entry => entry.range === range).slice(0, OLDER_RANGE_RESERVE)
  );
  for (const {version} of reserved) {
    if (kept.size >= limit) {
      break;
    }
    kept.add(version);
  }
  for (const {version} of representatives) {
    if (kept.size >= limit) {
      break;
    }
    kept.add(version);
  }
  for (let index = denseStart - 1; kept.size < limit && index > 0; index -= 1) {
    kept.add(versions[index]);
  }
  return versions.filter(version => kept.has(version));
}
