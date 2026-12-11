export type {
  NotebookCaptureAnswer,
  NotebookHistoryBundle,
  NotebookHistoryEntry,
  NotebookVersion,
  NotebookVersionAnswer,
  NotebookVersionCapture,
  NotebookVersionReason,
  NotebookVersions
} from '#/types/host.ts';
export {
  AUTOMATIC_VERSION_INTERVAL_MS,
  checkHasCaptureIntervalPassed,
  checkIsSameVersionContent,
  checkShouldCaptureVersion
} from '#/versionCapture.ts';
export {notebookVersionSchema} from '#/schemas/notebookVersion.ts';
export {BROWSER_NOTEBOOK_VERSIONS, MAX_NOTEBOOK_VERSIONS} from '#/versionLimit.ts';
export {thinNotebookVersions} from '#/versionThinning.ts';
export type {NotebookVersionContent} from '#/versionCapture.ts';
export {computeNotebookHistoryDigest} from '#/versionTransfer.ts';
