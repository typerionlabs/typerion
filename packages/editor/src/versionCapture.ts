import type {NotebookVersionReason} from '#/types/host.ts';

/*
 * Types.
 */

/** Authored source with an optional host-owned identity for non-text content. */
export type NotebookVersionContent = {
  readonly text: string;
  readonly contentIdentity?: string;
};

/*
 * Constants.
 */

/** Automatic captures share one cadence across stores. */
export const AUTOMATIC_VERSION_INTERVAL_MS = 10 * 60 * 1_000;

/*
 * Helpers.
 */

/** Identical consecutive source never creates another version, even at a protective boundary. */
export function checkShouldCaptureVersion(
  content: NotebookVersionContent & {
    readonly last: (NotebookVersionContent & {readonly capturedAt: number}) | undefined;
    readonly now: number;
    readonly reason: NotebookVersionReason;
  }
): boolean {
  const {last, now, reason} = content;
  if (last !== undefined && checkIsSameVersionContent(last, content)) {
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

/** Opaque identities include non-text content. Missing identities retain browser text equality. */
export function checkIsSameVersionContent(
  first: NotebookVersionContent,
  second: NotebookVersionContent
): boolean {
  return first.text === second.text && first.contentIdentity === second.contentIdentity;
}
