import {isDataCell} from '@typerionlabs/format/languages';
import type {
  ControlValue,
  DeferredFigure,
  FigureValue,
  RuntimeHost,
  TableMatch,
  TablePage,
  TableQuery
} from '@typerionlabs/runtime';
import type {RecordedCellSizing} from '@typerionlabs/runtime/recording';
import {useEffect, useState} from 'react';
import type {ReactNode} from 'react';

import {ChartData} from '#/ChartData.tsx';
import type {FigureMode} from '#/ChartData.tsx';
import {DataTable} from '#/DataTable.tsx';
import type {PickOutcome} from '#/DataTable.tsx';
import type {LiveRun} from '#/DisplayFrame.tsx';
import type {LoadRecordedFigure} from '#/recordedFigures.ts';
import type {CellRun} from '#/runStates.ts';
import type {ReaderCell} from '#/types/reader.ts';
import {ViewFrame} from '#/ViewFrame.tsx';
import {css, cva} from '#styled-system/css/index.js';

const STILL_RUNNING_MS = 10_000;

/** The copy's own locale, so a count reads the same on the server and in every reader's browser. */
const COUNT_LOCALE = 'en-US';

/** A view cell's frame, or none for any other cell. */
export function computeViewFrame(
  cell: ReaderCell,
  run: CellRun,
  sandboxOrigin: string,
  runtimeKey: number,
  placeholder: 'run-hint' | 'loading',
  copiedSizing: RecordedCellSizing | undefined
): ReactNode {
  if (cell.shell === undefined) {
    return undefined;
  }
  // A reader's view that won't draw has a notice beside it saying why, so it doesn't claim to be loading.
  const isNotComing =
    run.status === 'skipped' || run.status === 'failed' || (run.status === 'idle' && run.error !== undefined);
  const shown =
    (placeholder === 'loading' && isNotComing) || (placeholder === 'run-hint' && !checkShouldShowRunHint(run))
      ? 'none'
      : placeholder;
  return (
    <ViewFrame
      key={runtimeKey}
      cellName={cell.name}
      sandboxOrigin={sandboxOrigin}
      pageText={{legend: run.legend, readout: run.readout, caption: run.caption}}
      completedRevision={run.completedRevision}
      mode={placeholder === 'run-hint' ? 'edit' : 'read'}
      placeholder={shown}
      sizing={run.sizing?.view ?? copiedSizing?.view}
      image={run.viewImage}
      viewIdentity={run.viewIdentity}
    />
  );
}

/** The table on the page, or the sandbox frame for a figure. */
export function computeFigure(
  cell: Pick<ReaderCell, 'name' | 'language' | 'source'>,
  run: CellRun,
  sandboxOrigin: string,
  figure: FigureValue | DeferredFigure | undefined,
  tables: {
    readonly onQueryTable: (cellName: string, query: TableQuery) => Promise<TablePage | undefined>;
    readonly onRedrawChart: RuntimeHost['redrawChart'];
    readonly onPickRows: (rowIds: readonly string[]) => PickOutcome;
    readonly onMatchRows: (match: TableMatch) => PickOutcome;
    readonly onControlChange: (controlId: number, value: ControlValue) => void;
    readonly onLoadFigure?: LoadRecordedFigure | undefined;
  },
  copiedSizing: RecordedCellSizing | undefined,
  liveRun: 'pending' | 'ended' = 'pending',
  mode: FigureMode = 'edit'
): ReactNode {
  const queryPhase = run.status === 'running' ? 'running' : 'ready';
  if (run.display?.kind === 'table') {
    return (
      <DataTable
        cellName={cell.name}
        numberPrecision={isDataCell(cell) ? 'source' : 'computed'}
        table={run.display}
        picks={run.picks}
        queryPhase={queryPhase}
        onQuery={tables.onQueryTable}
        onPick={tables.onPickRows}
        onMatch={tables.onMatchRows}
      />
    );
  }
  if (figure === undefined) {
    return undefined;
  }
  const liveBinding = figure.kind === 'figure' ? undefined : figure.pick;
  const binding = liveBinding ?? figure.legendPick;
  const control = run.controls.find(
    candidate =>
      binding !== undefined &&
      candidate.kind === 'chartPick' &&
      candidate.id === binding.controlId &&
      (liveBinding === undefined || candidate.bindingId === liveBinding.bindingId)
  );
  const chartControl = control?.kind === 'chartPick' ? control : undefined;
  return (
    <ChartData
      cellName={cell.name}
      sandboxOrigin={sandboxOrigin}
      figure={figure}
      sizing={run.sizing?.display ?? copiedSizing?.display}
      liveRun={readLiveRun(run, liveRun)}
      figureMode={mode}
      control={chartControl}
      queryPhase={queryPhase}
      onQuery={tables.onQueryTable}
      onControlChange={tables.onControlChange}
      onRedrawChart={tables.onRedrawChart}
      onLoadFigure={tables.onLoadFigure}
    />
  );
}

/** A recorded figure's live run: from changed inputs, ended without drawing, or drawing from the same. */
function readLiveRun(run: CellRun, liveRun: 'pending' | 'ended'): LiveRun {
  if (run.hasRecordedResult && run.outdated !== undefined) {
    return 'changed';
  }
  return liveRun === 'ended' ? 'ended' : 'matching';
}

/** The figure a display frame draws, or `undefined` for none, or for a table, which no frame draws. */
export function readFigure(display: CellRun['display']): FigureValue | DeferredFigure | undefined {
  return display === undefined || display.kind === 'table' ? undefined : display;
}

/** A committed view or any other output replaces the instruction to run an empty cell. */
export function checkShouldShowRunHint(run: CellRun): boolean {
  return (
    run.completedRevision === 0 &&
    run.exports.length === 0 &&
    run.logs.length === 0 &&
    run.controls.length === 0 &&
    run.display === undefined &&
    run.viewImage === undefined &&
    run.caption === undefined &&
    run.readout === undefined &&
    run.legend.length === 0
  );
}

export function ConsoleLogList({run}: {readonly run: CellRun}) {
  return (
    <ol className={logList} tabIndex={0} aria-label="Console output">
      {run.omittedLogs > 0 && (
        <li className={logLine({level: 'info'})}>
          … {run.omittedLogs.toLocaleString(COUNT_LOCALE)} earlier {run.omittedLogs === 1 ? 'line' : 'lines'}
        </li>
      )}
      {run.logs.map((entry, index) => (
        // A run's log only grows, so a line's place is a stable identity.
        <li className={logLine({level: entry.level})} key={index}>
          {entry.text}
        </li>
      ))}
    </ol>
  );
}

/** @sideEffect Reads the monotonic clock and schedules an execution's shared Stop deadline. */
export function useIsLongRunning({status, startedAtMs}: CellRun): boolean {
  const deadline = startedAtMs === undefined ? undefined : startedAtMs + STILL_RUNNING_MS;
  const [elapsedDeadline, setElapsedDeadline] = useState<number | undefined>(() =>
    status === 'running' && deadline !== undefined && performance.now() >= deadline ? deadline : undefined
  );
  useEffect(() => {
    if (status !== 'running' || deadline === undefined) {
      return;
    }
    const remainingMs = Math.max(0, Math.ceil(deadline - performance.now()));
    const timer = window.setTimeout(() => setElapsedDeadline(deadline), remainingMs);
    return () => window.clearTimeout(timer);
  }, [status, deadline]);
  return status === 'running' && deadline !== undefined && elapsedDeadline === deadline;
}

const logList = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'log',
  maxHeight: 'log',
  overflowY: 'auto',
  overscrollBehavior: 'contain'
});

const logLine = cva({
  base: {
    fontFamily: 'code',
    fontSize: 'log',
    lineHeight: 'body',
    color: 'text',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere'
  },
  variants: {
    level: {
      log: {},
      info: {},
      warn: {color: 'warning'},
      error: {color: 'danger'},
      debug: {color: 'text.muted'}
    }
  }
});
