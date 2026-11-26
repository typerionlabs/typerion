/*
 * A reader page recording its own first render. A recorder that drives the page leaves an object on
 * the window before the page's scripts run. A reader that finds it, and knows what it is a reader of,
 * runs every cell at once, keeps each cell's first result, and hands the record back through that
 * object. Read only in effects, so the server's paint is the same with a recorder or without.
 */

import {PAGE_RECORDER} from '@typerionlabs/runtime/page-recorder';
import type {PageRecorder} from '@typerionlabs/runtime/page-recorder';
import type {RecordedViewIdentity, RecordedViewSnapshot} from '@typerionlabs/runtime/recording';

import type {RunStore} from '#/runStore.ts';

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
  identity: RecordedViewIdentity | undefined
): Promise<ReaderRecording | undefined> {
  const recorder = (window as unknown as Partial<Record<typeof PAGE_RECORDER, PageRecorder>>)[PAGE_RECORDER];
  if (recorder === undefined || identity === undefined) {
    return undefined;
  }
  const {createFirstRenderCapture, serializeRecordedView} = await import('@typerionlabs/runtime/recording');
  const open: {stop: (() => void) | undefined} = {stop: undefined};
  return {
    begin: (runs, runId, exportTable) => {
      // A runtime that restarts runs again, and the newest run is the one a recorder gets.
      open.stop?.();
      const capture = createFirstRenderCapture({runId, identity});
      const settled: {resolve: () => void} = {resolve: () => undefined};
      recorder.ran = new Promise<void>(resolve => {
        settled.resolve = resolve;
      });
      const stop = runs.subscribeRuntimeMessages(({message}) => {
        capture.observe(message);
        if (message.type === 'run-finished' && message.runId === runId) {
          settled.resolve();
        }
      });
      open.stop = () => {
        stop();
        capture.dispose();
      };
      recorder.leaveOutRunning = capture.leaveOutRunning;
      recorder.finish = async sizing => {
        stop();
        open.stop = undefined;
        const snapshot = capture.finish(new Map(sizing));
        const cells = new Map(snapshot.cells);
        // Closing can race the frame's own deadline, so an unfinished paint is not a clean recording.
        for (const output of document.querySelectorAll<HTMLElement>(
          '[data-display-state="failed"], [data-display-state="pending"]'
        )) {
          const cellName = output.dataset.displayCell;
          const cell = cellName === undefined ? undefined : snapshot.cells.get(cellName);
          if (
            cellName !== undefined &&
            cell?.status === 'finished' &&
            cell.display !== undefined &&
            cell.display.kind !== 'table'
          ) {
            cells.set(cellName, {
              status: 'failed',
              error: output.dataset.displayError ?? "The figure didn't finish drawing.",
              logs: cell.logs,
              omittedLogs: cell.omittedLogs,
              controls: cell.controls
            });
          }
        }
        const recorded = {...snapshot, cells};
        const tables = await exportTables(recorded, exportTable);
        const {manifest, assets} = await serializeRecordedView(recorded, tables);
        return {manifest, assets: [...assets], stuck: snapshot.stuck};
      };
    }
  };
}

/**
 * Each finished table's whole table, by cell, as the runtime exports it. A table it doesn't export,
 * such as one longer than a record keeps, is recorded without it.
 * @sideEffect Asks the runtime for each table.
 */
async function exportTables(
  snapshot: RecordedViewSnapshot,
  exportTable: Parameters<ReaderRecording['begin']>[2]
): Promise<ReadonlyMap<string, string>> {
  const tableCells = [...snapshot.cells].flatMap(([cellName, cell]) =>
    cell.status === 'finished' && cell.display?.kind === 'table' ? [cellName] : []
  );
  const exported = await Promise.all(
    tableCells.map(async cellName => [cellName, await exportTable(cellName)] as const)
  );
  return new Map(
    exported.flatMap(([cellName, json]) => (json === undefined ? [] : [[cellName, json] as const]))
  );
}
