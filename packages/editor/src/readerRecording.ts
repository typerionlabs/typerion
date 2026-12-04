/*
 * A reader page recording its own first render. A recorder that drives the page leaves an object on
 * the window before the page's scripts run. A reader that finds it, and knows what it is a reader of,
 * runs every cell at once, keeps each cell's first result, and hands the record back through that
 * object. Read only in effects, so the server's paint is the same with a recorder or without.
 */

import {PAGE_RECORDER} from '@typerionlabs/runtime/page-recorder';
import type {PageRecorder} from '@typerionlabs/runtime/page-recorder';
import type {RecordedViewIdentity} from '@typerionlabs/runtime/recording';

import type {RunStore} from '#/runStore.ts';
import type {NotebookReaderSource} from '#/types/reader.ts';

/*
 * Types.
 */

export type ReaderRecording = {
  /**
   * `exportTable` asks the runtime for each table the record keeps whole.
   * @sideEffect Starts keeping the run's reports, and gives the recorder its half.
   */
  readonly begin: (
    runs: RunStore,
    runId: number,
    exportTable: (cellName: string) => Promise<string | undefined>
  ) => void;
};

/*
 * Helpers.
 */

/**
 * The page's recording, or `undefined` for a page no recorder drives or a reader that wasn't told its
 * identity. The capture loads only here, so no reader's first load carries it.
 * @sideEffect Reads the window, and loads the capture for a recorded page.
 */
export async function openReaderRecording(
  identity: RecordedViewIdentity | undefined,
  source: NotebookReaderSource
): Promise<ReaderRecording | undefined> {
  const recorder = (window as unknown as Partial<Record<typeof PAGE_RECORDER, PageRecorder>>)[PAGE_RECORDER];
  if (recorder === undefined || identity === undefined) {
    return undefined;
  }
  // Only recorder-driven pages need the capture plug-in, not ordinary readers' first load.
  const {createReaderRecording} = await import('#/readerCapture.ts');
  return createReaderRecording(identity, recorder, source);
}
