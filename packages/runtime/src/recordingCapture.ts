import * as v from 'valibot';

import {computeRecordedControls} from '#/schemas/controls.ts';
import {computeRecordedDisplay} from '#/schemas/displays.ts';
import type {DisplayValue} from '#/schemas/displays.ts';
import type {LegendEntry, RuntimeMessage} from '#/schemas/messages.ts';
import {MAX_LOG_ENTRIES, textSchema} from '#/schemas/outputValues.ts';
import {recordedHashSchema} from '#/schemas/recordedAssets.ts';
import {
  recordedCellSizingSchema,
  recordedCellSnapshotSchema,
  RECORDED_VIEW_VERSION
} from '#/schemas/recording.ts';
import type {
  RecordedCellSizing,
  RecordedCellSnapshot,
  RecordedViewIdentity,
  RecordedViewSnapshot
} from '#/schemas/recording.ts';

/*
 * Types.
 */

export type FirstRenderCapture = {
  /** @sideEffect Retains the selected run's first terminal observations. */
  readonly observe: (message: RuntimeMessage) => void;
  /**
   * Leaves out of the record every cell running now, and each cell its failure holds back, so a reader's
   * own run decides what they see.
   * @sideEffect Marks the running cells.
   */
  readonly leaveOutRunning: () => void;
  /** @sideEffect Closes capture and releases working state. */
  readonly finish: (sizingByCell?: ReadonlyMap<string, RecordedCellSizing>) => CapturedView;
  /** @sideEffect Retires this capture and releases retained observations. */
  readonly dispose: () => void;
};

/** A capture's record, and the cells it left out that started and never finished, in notebook order. */
export type CapturedView = RecordedViewSnapshot & {readonly stuck: readonly string[]};

type LogEntry = Extract<RuntimeMessage, {type: 'cell-log'}>['entries'][number];

type CellMessage = Extract<RuntimeMessage, {name: string}>;

type TerminalMessage = Extract<RuntimeMessage, {type: 'cell-finished' | 'cell-failed' | 'cell-skipped'}>;

type WorkingCell = {
  readonly logs: LogEntry[];
  nextLogIndex: number;
  omittedLogs: number;
  text?: readonly string[];
  legend?: readonly LegendEntry[];
  caption?: string;
  readout?: string;
};

/**
 * Observes one fresh RuntimeHost. The caller selects its run before async results arrive.
 * First terminal output does not attest runtime history or wait for arbitrary DOM work.
 */
export function createFirstRenderCapture({
  runId,
  identity
}: {
  readonly runId: number;
  readonly identity: RecordedViewIdentity;
}): FirstRenderCapture {
  if (!Number.isSafeInteger(runId) || runId < 0) {
    throw new Error('First-render capture requires a nonnegative safe-integer runId.');
  }

  const expectedNames = new Set<string>();
  for (const name of identity.cellNames) {
    expectedNames.add(v.parse(textSchema, name));
  }
  const requiredNames = new Set(identity.expectedCellNames ?? expectedNames);
  const state: {
    closed: boolean;
    source: Pick<RecordedViewIdentity, 'notebookHash' | 'frameCssHash'> | undefined;
  } = {
    closed: false,
    source: {
      notebookHash: v.parse(recordedHashSchema, identity.notebookHash),
      frameCssHash: v.parse(recordedHashSchema, identity.frameCssHash)
    }
  };
  const cells = new Map<string, WorkingCell | RecordedCellSnapshot>();
  const leftOut = new Set<string>();

  /** @sideEffect Closes capture and releases retained observations. */
  function dispose(): void {
    state.closed = true;
    state.source = undefined;
    expectedNames.clear();
    requiredNames.clear();
    cells.clear();
    leftOut.clear();
  }

  /** @sideEffect Retains the selected run's first terminal observations. */
  function observe(message: RuntimeMessage): void {
    if (state.closed || !isSelectedCellMessage(message, runId, expectedNames)) {
      return;
    }
    captureCellMessage(cells, message);
  }

  /** @sideEffect Marks each cell that has started and not yet ended. */
  function leaveOutRunning(): void {
    if (state.closed) {
      return;
    }
    for (const [name, cell] of cells) {
      if (!('status' in cell)) {
        leftOut.add(name);
      }
    }
  }

  /** @sideEffect Closes capture and releases working state, including on failure. */
  function finish(sizingByCell?: ReadonlyMap<string, RecordedCellSizing>): CapturedView {
    if (state.closed || state.source === undefined) {
      throw new Error('First-render capture is already closed.');
    }
    state.closed = true;
    try {
      const snapshot = computeCapturedSnapshot(expectedNames, requiredNames, cells, leftOut, state.source);
      applyMeasuredSizing(snapshot, sizingByCell);
      return snapshot;
    } finally {
      dispose();
    }
  }

  return {observe, leaveOutRunning, finish, dispose};
}

/*
 * Helpers.
 */

function isSelectedCellMessage(
  message: RuntimeMessage,
  runId: number,
  expectedNames: ReadonlySet<string>
): message is CellMessage {
  if (!('name' in message) || !expectedNames.has(message.name)) {
    return false;
  }
  return !('runId' in message) || message.runId === runId;
}

/** @sideEffect Updates an admitted cell until its first terminal snapshot. */
function captureCellMessage(
  cells: Map<string, WorkingCell | RecordedCellSnapshot>,
  message: CellMessage
): void {
  const cell = cells.get(message.name);
  if (checkHasTerminal(cell)) {
    return;
  }
  switch (message.type) {
    case 'cell-started':
      cells.set(message.name, createWorkingCell());
      return;
    case 'cell-finished':
    case 'cell-failed':
    case 'cell-skipped':
      cells.set(message.name, computeTerminalSnapshot(message, cell ?? createWorkingCell()));
      return;
    default:
      if (cell !== undefined) {
        captureCellProgress(cell, message);
      }
  }
}

/** @sideEffect Retains bounded logs and copies the latest text and page text before terminal output. */
function captureCellProgress(cell: WorkingCell, message: CellMessage): void {
  switch (message.type) {
    case 'cell-log':
      appendLogs(cell, message);
      return;
    case 'cell-text':
      cell.text = message.values.slice();
      return;
    case 'cell-legend':
      cell.legend = message.entries.map(entry => ({...entry}));
      return;
    case 'cell-caption':
      cell.caption = message.text;
      return;
    case 'cell-readout':
      cell.readout = message.text;
      return;
  }
}

/**
 * Only expected runtime outputs can be omitted. Static prose already renders from its source.
 * A running cell left out deliberately also holds back the cells skipped behind it.
 */
function computeCapturedSnapshot(
  expectedNames: ReadonlySet<string>,
  requiredNames: ReadonlySet<string>,
  cells: ReadonlyMap<string, WorkingCell | RecordedCellSnapshot>,
  leftOut: ReadonlySet<string>,
  source: Pick<RecordedViewIdentity, 'notebookHash' | 'frameCssHash'>
) {
  const observed = new Map<string, RecordedCellSnapshot>();
  const omitted: string[] = [];
  const stuck: string[] = [];
  for (const name of expectedNames) {
    const cell = cells.get(name);
    if (checkHasTerminal(cell) && !checkIsLeftOut(cells, leftOut, name, new Set())) {
      observed.set(name, cell);
      continue;
    }
    if (!requiredNames.has(name)) {
      continue;
    }
    omitted.push(name);
    if (cell !== undefined && !('status' in cell)) {
      stuck.push(name);
    }
  }
  if (requiredNames.size > 0 && observed.size === 0) {
    throw new Error('First-render capture observed no terminal cells in the selected run.');
  }
  return {
    version: RECORDED_VIEW_VERSION,
    ...source,
    cells: observed,
    omitted,
    stuck
  } satisfies CapturedView;
}

function checkHasTerminal(
  cell: WorkingCell | RecordedCellSnapshot | undefined
): cell is RecordedCellSnapshot {
  return cell !== undefined && 'status' in cell;
}

/** Whether `name` was left out while it ran, or was skipped behind a cell that was, at any depth. */
function checkIsLeftOut(
  cells: ReadonlyMap<string, WorkingCell | RecordedCellSnapshot>,
  leftOut: ReadonlySet<string>,
  name: string,
  visited: Set<string>
): boolean {
  if (leftOut.has(name)) {
    return true;
  }
  const cell = cells.get(name);
  if (cell === undefined || !('status' in cell) || cell.status !== 'skipped' || visited.has(name)) {
    return false;
  }
  visited.add(name);
  return checkIsLeftOut(cells, leftOut, cell.blockedBy, visited);
}

/**
 * Attaches validated measurements only to captured terminal cells and displays. A left out cell runs
 * live for its reader, who sizes its frames then, so a frame measured while it ran is dropped.
 * @sideEffect Replaces each measured cell in `snapshot`.
 */
function applyMeasuredSizing(
  snapshot: {readonly cells: Map<string, RecordedCellSnapshot>; readonly omitted: readonly string[]},
  sizingByCell: ReadonlyMap<string, RecordedCellSizing> | undefined
): void {
  if (sizingByCell === undefined) {
    return;
  }
  const observed = snapshot.cells;
  for (const [name, sizing] of sizingByCell) {
    const cell = observed.get(name);
    if (cell === undefined && snapshot.omitted.includes(name)) {
      continue;
    }
    if (cell === undefined) {
      throw new Error(`Sizing for ${JSON.stringify(name)} has no terminal cell in this capture.`);
    }
    const measured = v.parse(recordedCellSizingSchema, sizing);
    if (measured.display !== undefined && (cell.status !== 'finished' || cell.display === undefined)) {
      throw new Error(`Display sizing for ${JSON.stringify(name)} has no captured display.`);
    }
    observed.set(name, {...cell, sizing: measured});
  }
}

function createWorkingCell(): WorkingCell {
  return {logs: [], nextLogIndex: 0, omittedLogs: 0};
}

/** @sideEffect Appends bounded log entries to `cell`. */
function appendLogs(cell: WorkingCell, message: Extract<RuntimeMessage, {type: 'cell-log'}>): void {
  cell.omittedLogs += message.omitted;
  // A bounded ring avoids copying the retained log on every append.
  for (const entry of message.entries) {
    if (cell.logs.length === MAX_LOG_ENTRIES) {
      cell.omittedLogs += 1;
    }
    cell.logs[cell.nextLogIndex] = {...entry};
    cell.nextLogIndex = (cell.nextLogIndex + 1) % MAX_LOG_ENTRIES;
  }
}

function computeTerminalSnapshot(message: TerminalMessage, cell: WorkingCell): RecordedCellSnapshot {
  const common = {
    logs: computeOrderedLogs(cell),
    omittedLogs: cell.omittedLogs,
    text: cell.text,
    legend: cell.legend,
    caption: cell.caption,
    readout: cell.readout
  };
  switch (message.type) {
    case 'cell-finished':
      return v.parse(recordedCellSnapshotSchema, {
        ...common,
        status: 'finished',
        exports: message.exports,
        controls: computeRecordedControls(message.controls),
        display: computeDisplay(message.display)
      });
    case 'cell-failed': {
      const failed = {
        ...common,
        status: 'failed' as const,
        error: message.error,
        waitingForFile: message.waitingForFile
      };
      if (!Object.hasOwn(message, 'controls')) {
        return v.parse(recordedCellSnapshotSchema, failed);
      }
      if (message.controls === undefined) {
        return v.parse(recordedCellSnapshotSchema, {...failed, controls: undefined});
      }
      return v.parse(recordedCellSnapshotSchema, {
        ...failed,
        controls: computeRecordedControls(message.controls)
      });
    }
    case 'cell-skipped':
      return v.parse(recordedCellSnapshotSchema, {
        ...common,
        status: 'skipped',
        blockedBy: message.blockedBy,
        waitingForFile: message.waitingForFile
      });
  }
}

function computeOrderedLogs(cell: WorkingCell): readonly LogEntry[] {
  if (cell.logs.length < MAX_LOG_ENTRIES || cell.nextLogIndex === 0) {
    return cell.logs;
  }
  return cell.logs.slice(cell.nextLogIndex).concat(cell.logs.slice(0, cell.nextLogIndex));
}

function computeDisplay(display: DisplayValue | undefined) {
  if (display === undefined) {
    return undefined;
  }
  return computeRecordedDisplay(display);
}
