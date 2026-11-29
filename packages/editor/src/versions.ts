export type {
  NotebookVersion,
  NotebookVersionCapture,
  NotebookVersionReason,
  NotebookVersions
} from '#/types/host.ts';
export {AUTOMATIC_VERSION_INTERVAL_MS, checkShouldCaptureVersion} from '#/versionCapture.ts';
export {MAX_NOTEBOOK_VERSIONS, thinNotebookVersions} from '#/versionThinning.ts';
