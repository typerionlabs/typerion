import type {PageRecorder} from '@typerionlabs/runtime/page-recorder';
import {createFirstRenderCapture, serializeRecordedView} from '@typerionlabs/runtime/recording';
import type {RecordedViewIdentity, RecordedViewSnapshot} from '@typerionlabs/runtime/recording';

import type {ReaderRecording} from '#/readerRecording.ts';
import type {NotebookReaderSource} from '#/types/reader.ts';

/** The first-render capture for one recorder-driven reader. */
export function createReaderRecording(
  identity: RecordedViewIdentity,
  recorder: PageRecorder,
  source: NotebookReaderSource
): ReaderRecording {
  const open: {stop: (() => void) | undefined} = {stop: undefined};
  recorder.pictureSource = {
    cells: source.page.cells,
    hasImports: source.program.imports !== undefined
  };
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

/*
 * Helpers.
 */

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
