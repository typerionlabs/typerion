import type {
  ControlValue,
  DisplayValue,
  FigureValue,
  TableMatch,
  TablePage,
  TableQuery
} from '@typerionlabs/runtime';
import {useEffect, useState} from 'react';
import type {ReactNode} from 'react';

import {ChartData} from '#/ChartData.tsx';
import {DataTable} from '#/DataTable.tsx';
import type {PickOutcome} from '#/DataTable.tsx';
import {DisplayFrame} from '#/DisplayFrame.tsx';
import type {CellRun} from '#/runStates.ts';
import type {ReaderCell} from '#/types/reader.ts';
import {ViewFrame} from '#/ViewFrame.tsx';
import {css, cva} from '#styled-system/css/index.js';

const STILL_RUNNING_MS = 10_000;

/** A view cell's frame, drawn with the controls it's given in its figure, or none for any other cell. */
export function computeViewFrame(
  cell: ReaderCell,
  run: CellRun,
  sandboxOrigin: string,
  runtimeKey: number,
  placeholder: 'run-hint' | 'loading'
): ((controls: ReactNode) => ReactNode) | undefined {
  if (cell.shell === undefined) {
    return undefined;
  }
  // A reader's view that won't draw has a notice beside it saying why, so it doesn't claim to be loading.
  const isNotComing = run.status === 'skipped' || run.status === 'failed';
  const shown = placeholder === 'loading' && isNotComing ? 'none' : placeholder;
  return controls => (
    <ViewFrame
      key={runtimeKey}
      cellName={cell.name}
      sandboxOrigin={sandboxOrigin}
      pageText={{legend: run.legend, readout: run.readout, caption: run.caption}}
      controls={controls}
      completedRevision={run.completedRevision}
      placeholder={shown}
    />
  );
}

/** The table on the page, or the sandbox frame for a figure. */
export function computeFigure(
  cellName: string,
  run: CellRun,
  sandboxOrigin: string,
  figure: FigureValue | undefined,
  tables: {
    readonly onQueryTable: (cellName: string, query: TableQuery) => Promise<TablePage | undefined>;
    readonly onPickRows: (rowIds: readonly string[]) => PickOutcome;
    readonly onMatchRows: (match: TableMatch) => PickOutcome;
    readonly onControlChange: (controlId: number, value: ControlValue) => void;
  }
): ReactNode {
  if (run.display?.kind === 'table') {
    return (
      <DataTable
        cellName={cellName}
        table={run.display}
        picks={run.picks}
        onQuery={tables.onQueryTable}
        onPick={tables.onPickRows}
        onMatch={tables.onMatchRows}
      />
    );
  }
  if (figure === undefined) {
    return undefined;
  }
  const binding = figure.kind === 'vega-lite' ? figure.pick : undefined;
  const control = run.controls.find(
    candidate =>
      binding !== undefined &&
      candidate.kind === 'chartPick' &&
      candidate.id === binding.controlId &&
      candidate.bindingId === binding.bindingId
  );
  if (figure.kind === 'vega-lite' && (figure.data !== undefined || figure.dataError !== undefined)) {
    const chartControl = control?.kind === 'chartPick' ? control : undefined;
    return (
      <ChartData
        cellName={cellName}
        sandboxOrigin={sandboxOrigin}
        figure={figure}
        control={chartControl}
        onQuery={tables.onQueryTable}
        onControlChange={tables.onControlChange}
      />
    );
  }
  const picking = readPicking();
  function readPicking() {
    if (control?.kind !== 'chartPick') {
      return undefined;
    }
    return {control, onChange: (value: ControlValue) => tables.onControlChange(control.id, value)};
  }
  return (
    <DisplayFrame cellName={cellName} sandboxOrigin={sandboxOrigin} display={figure} picking={picking} />
  );
}

/** The figure a display frame draws, or `undefined` for none, or for a table, which no frame draws. */
export function readFigure(display: DisplayValue | undefined): FigureValue | undefined {
  return display === undefined || display.kind === 'table' ? undefined : display;
}

export function ConsoleLogList({run}: {readonly run: CellRun}) {
  return (
    <ol className={logList} tabIndex={0} aria-label="Console output">
      {run.omittedLogs > 0 && (
        <li className={logLine({level: 'info'})}>
          … {run.omittedLogs} earlier {run.omittedLogs === 1 ? 'line' : 'lines'}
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
