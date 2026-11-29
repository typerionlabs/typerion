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
const OTHER_WRITER_REASONS: Readonly<Partial<Record<NotebookVersion['reason'], true>>> = {
  conflict: true,
  'other-writer': true
};
const TIME_RANGES = [
  {name: 'hour', size: HOUR_MS, offset: 0},
  {name: 'day', size: DAY_MS, offset: 0},
  {name: 'week', size: WEEK_MS, offset: WEEK_OFFSET_MS}
] as const;

/*
 * Helpers.
 */

/** Oldest first in and out. A continuing other-writer run cannot thin its preceding own-work anchor. */
export function thinNotebookVersions(versions: readonly NotebookVersion[]): readonly NotebookVersion[] {
  if (versions.length <= MAX_NOTEBOOK_VERSIONS) {
    return versions;
  }
  const newest = versions.at(-1)!;
  const denseStart = versions.length - DENSE_VERSION_COUNT;
  const ownIndex = versions.findLastIndex(version => !OTHER_WRITER_REASONS[version.reason]);
  const anchors = OTHER_WRITER_REASONS[newest.reason]
    ? versions.slice(Math.max(0, ownIndex), ownIndex + 2)
    : [];
  const kept = new Set([versions[0], ...versions.slice(denseStart), ...anchors]);
  const buckets = new Map<
    string,
    {version: NotebookVersion; range: 'hour' | 'day' | 'week'; index: number}
  >();
  for (const [index, version] of versions.slice(1, denseStart).entries()) {
    const age = newest.capturedAt - version.capturedAt;
    const range = TIME_RANGES[Number(age >= DAY_MS) + Number(age >= WEEK_MS)];
    const key = `${range.name}:${Math.floor((version.capturedAt + range.offset) / range.size)}`;
    const preceding = buckets.get(key);
    if (
      preceding !== undefined &&
      !OTHER_WRITER_REASONS[preceding.version.reason] &&
      OTHER_WRITER_REASONS[version.reason]
    ) {
      continue;
    }
    buckets.set(key, {version, range: range.name, index});
  }
  const representatives = [...buckets.values()].toSorted((first, second) => second.index - first.index);
  const reserved = (['day', 'week'] as const).flatMap(range =>
    representatives.filter(entry => entry.range === range).slice(0, OLDER_RANGE_RESERVE)
  );
  for (const {version} of reserved) {
    kept.add(version);
  }
  for (const {version} of representatives) {
    if (kept.size >= MAX_NOTEBOOK_VERSIONS) {
      break;
    }
    kept.add(version);
  }
  return versions.filter(version => kept.has(version));
}
