import type {NotebookVersionReason} from '#/types/host.ts';

/*
 * Constants.
 */

/** Automatic captures share one cadence across stores. */
export const AUTOMATIC_VERSION_INTERVAL_MS = 10 * 60 * 1_000;

/*
 * Helpers.
 */

/** Identical consecutive source never creates another version, even at a protective boundary. */
export function checkShouldCaptureVersion({
  last,
  now,
  reason,
  text
}: {
  readonly last: {readonly capturedAt: number; readonly text: string} | undefined;
  readonly now: number;
  readonly reason: NotebookVersionReason;
  readonly text: string;
}): boolean {
  if (last?.text === text) {
    return false;
  }
  return reason !== 'automatic' || checkHasCaptureIntervalPassed(last?.capturedAt, now);
}

/** Clock rollback must not suspend captures until wall time catches up. */
export function checkHasCaptureIntervalPassed(lastCapturedAt: number | undefined, now: number): boolean {
  if (lastCapturedAt === undefined) {
    return true;
  }
  const elapsed = now - lastCapturedAt;
  return elapsed < 0 || elapsed >= AUTOMATIC_VERSION_INTERVAL_MS;
}
