import type {NotebookVersion} from '#/types/host.ts';

/*
 * Constants.
 */

export const MAX_NOTEBOOK_VERSIONS = 25;

const DENSE_VERSION_COUNT = 8;
const HOUR_MS = 60 * 60 * 1_000;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
// The epoch starts on Thursday. This offset makes week buckets start on Monday in UTC.
const WEEK_OFFSET_MS = 3 * DAY_MS;

/*
 * Helpers.
 */

/** Oldest first in and out. Admission order survives clock changes and thinning. */
export function thinNotebookVersions(versions: readonly NotebookVersion[]): readonly NotebookVersion[] {
  if (versions.length <= MAX_NOTEBOOK_VERSIONS) {
    return versions;
  }
  const newest = versions.at(-1)!;
  const oldest = versions[0];
  const denseStart = versions.length - DENSE_VERSION_COUNT;
  const buckets = new Set<string>();
  const sparse = versions.slice(1, denseStart).toReversed();
  const representatives = sparse.filter(version => {
    const bucket = computeBucket(version.capturedAt, newest.capturedAt);
    if (buckets.has(bucket)) {
      return false;
    }
    buckets.add(bucket);
    return true;
  });
  const available = MAX_NOTEBOOK_VERSIONS - DENSE_VERSION_COUNT - 1;
  const kept = new Set(representatives.slice(0, available));
  return versions.filter((version, index) => version === oldest || index >= denseStart || kept.has(version));
}

function computeBucket(at: number, newestAt: number): string {
  const age = newestAt - at;
  if (age < DAY_MS) {
    return `hour:${Math.floor(at / HOUR_MS)}`;
  }
  if (age < WEEK_MS) {
    return `day:${Math.floor(at / DAY_MS)}`;
  }
  return `week:${Math.floor((at + WEEK_OFFSET_MS) / WEEK_MS)}`;
}
