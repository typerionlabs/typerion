import type {Cell} from '@typerionlabs/format';
import type {listTextPlaceholders} from '@typerionlabs/format/cells';
import type {ControlValue, RunCell, RunDependencies, RuntimeHost, TableMatch} from '@typerionlabs/runtime';

import type {PickOutcome} from '#/DataTable.tsx';
import {computeImportSpellings} from '#/importSpellings.ts';
import {withRunAnnouncer} from '#/lib/runAnnouncerLoad.ts';
import type {ResultInputs} from '#/resultFreshness.ts';
import {
  pickTableMatch,
  pickTableRows,
  prepareRunSources,
  prepareRunSignatures,
  holdUnsentMove,
  readNextPickRevision,
  sendControlValue
} from '#/runStates.ts';
import type {NotebookRun, RunSources} from '#/runStates.ts';
import type {RunStore} from '#/runStore.ts';
import type {PreparedTextTemplate} from '#/textTemplate.ts';
import type {useNotebookRuntime} from '#/useNotebookRuntime.ts';

/*
 * Types.
 */

/**
 * What a run brings beside its cells: the notebooks it imports, its lock's files, and the cells that sit
 * out for errors.
 */
type RunInputs = {
  readonly dependencies: RunDependencies | undefined;
  readonly files: Readonly<Record<string, string>> | undefined;
  readonly satOut: readonly string[];
  readonly execute: readonly string[] | undefined;
};

/*
 * Constants.
 */

const NO_TEXT_EXPRESSIONS: readonly string[] = [];

const NO_CELL_NAMES: readonly string[] = [];

/**
 * What the page says when the runtime refuses a run the editor built. Only a fault in Typerion makes
 * one, so it names no cell and asks only for what fixes a stuck runtime.
 */
const REFUSED_RUN =
  'This notebook couldn’t start running. It’s a fault in Typerion. Reload the page and run it again.';

/**
 * Admits a complete program and captures its text before any native result can arrive. A run the
 * runtime refuses starts nothing and says so on the page, with the runtime's own reason in the console
 * beside `notebook`, which names the notebook there. `files` is the lock's `[data]` table, and `satOut`
 * the cells the program holds back for errors.
 * @returns The run's id, or `undefined` when no run started.
 * @sideEffect Starts a run, or logs its refusal, and updates the run state.
 */
export function runReaderProgram(
  session: ReturnType<typeof useNotebookRuntime>,
  cells: readonly RunCell[],
  moduleUrlByPackage: ReadonlyMap<string, string>,
  sources: RunSources,
  admission: 'near' | 'all',
  dependencies: RunDependencies | undefined,
  notebook: string,
  files: Readonly<Record<string, string>> | undefined,
  satOut: readonly string[] = NO_CELL_NAMES,
  execution?: {
    readonly cells: readonly string[];
    readonly signatureByCell: ReadonlyMap<string, string>;
    readonly resultInputs: ResultInputs;
  }
): number | undefined {
  const runtime = session.runtimeRef.current;
  if (runtime === undefined) {
    throw new Error('The notebook runtime is unavailable.');
  }
  const inputs = {dependencies, files, satOut, execute: execution?.cells};
  const runId = tryStartRun(runtime, cells, moduleUrlByPackage, admission, inputs, notebook);
  if (runId === undefined) {
    session.runs.update(current => ({...current, uncaught: REFUSED_RUN}));
    return undefined;
  }
  const spellings = dependencies === undefined ? undefined : computeImportSpellings(dependencies);
  session.runs.update(current => {
    const captured =
      execution === undefined
        ? current
        : {
            ...current,
            resultInputsByRun: new Map(current.resultInputsByRun).set(runId, execution.resultInputs)
          };
    const prepared = prepareRunSources(captured, runId, sources, spellings);
    return execution === undefined
      ? prepared
      : prepareRunSignatures(prepared, runId, execution.signatureByCell, execution.cells);
  });
  return runId;
}

/*
 * Helpers.
 */

/**
 * A move made while no ready runtime can take it is shown and kept, and reaches the cell once its next
 * run has made the control.
 * @sideEffect Sends admitted input to the runtime before showing the move, and lets its reruns speak.
 */
export function changeReaderControl(
  runtime: RuntimeHost | undefined,
  runs: RunStore,
  cellName: string,
  controlId: number,
  value: ControlValue
): void {
  const isTaken = runtime !== undefined && runs.read().load === 'ready';
  noteAct(runs);
  runtime?.setControl(cellName, controlId, value);
  runs.update(current => {
    const moved = sendControlValue(current, cellName, controlId, value);
    return isTaken ? moved : holdUnsentMove(moved, cellName, controlId);
  });
}

/**
 * @sideEffect Admits table picks before showing them, retaining a refused selection, and lets their
 * reruns speak.
 */
export function pickRows(
  runtime: RuntimeHost | undefined,
  runs: RunStore,
  cellName: string,
  rowIds: readonly string[]
): PickOutcome {
  const revision = readNextPickRevision(runs.read(), cellName);
  noteAct(runs);
  try {
    runtime?.setTableSelection(cellName, rowIds, revision);
  } catch {
    return 'refused';
  }
  runs.update(current => pickTableRows(current, cellName, rowIds, revision));
  return 'sent';
}

/**
 * @sideEffect Admits a table match before showing it, retaining a refused selection, and lets its
 * reruns speak.
 */
export function matchRows(
  runtime: RuntimeHost | undefined,
  runs: RunStore,
  cellName: string,
  match: TableMatch
): PickOutcome {
  const revision = readNextPickRevision(runs.read(), cellName);
  noteAct(runs);
  try {
    runtime?.setTableMatch(cellName, match, revision);
  } catch {
    return 'refused';
  }
  runs.update(current => pickTableMatch(current, cellName, match, revision));
  return 'sent';
}

/**
 * Seeds fresh cell incarnations before any cell reads its controls or picked rows.
 * @sideEffect Sends retained table selections to the runtime.
 */
export function restoreReaderState(
  runtime: RuntimeHost,
  cells: readonly RunCell[],
  run: NotebookRun,
  restore: 'all' | ReadonlySet<string>
): readonly RunCell[] {
  if (restore !== 'all' && restore.size === 0) {
    return cells;
  }
  return cells.map(cell => {
    if (restore !== 'all' && !restore.has(cell.name)) {
      return cell;
    }
    const retained = run.cells.get(cell.name);
    if (retained === undefined) {
      return cell;
    }
    const {picks} = retained;
    if (picks.revision > 0) {
      if (picks.match === undefined) {
        runtime.setTableSelection(cell.name, picks.rowIds, picks.revision);
      } else {
        runtime.setTableMatch(cell.name, picks.match, picks.revision);
      }
    }
    return retained.controlState.length === 0 ? cell : {...cell, restoreControls: retained.controlState};
  });
}

/** @sideEffect Loads the canonical lexer only when exact prepared expressions are unavailable. */
export async function readRunSources(
  cells: readonly Cell[],
  templates?: ReadonlyMap<string, PreparedTextTemplate>
): Promise<RunSources> {
  const sources = new Map<string, {readonly expressions: readonly string[]}>();
  let readText: typeof listTextPlaceholders | undefined;
  for (const cell of cells) {
    let expressions = NO_TEXT_EXPRESSIONS;
    const prepared = templates?.get(cell.name);
    if (cell.language === 'md' && prepared?.source === cell.source) {
      expressions = prepared.expressions;
    } else if (cell.language === 'md') {
      readText ??= (await import('@typerionlabs/format/cells')).listTextPlaceholders;
      const placeholders = readText(cell.source);
      if (placeholders.length > 0) {
        expressions = placeholders.map(placeholder => placeholder.expression.trim());
      }
    }
    sources.set(cell.name, {expressions});
  }
  return sources;
}

/** @sideEffect Starts a run, or logs the runtime's refusal of it with `notebook`. */
function tryStartRun(
  runtime: RuntimeHost,
  cells: readonly RunCell[],
  moduleUrlByPackage: ReadonlyMap<string, string>,
  admission: 'near' | 'all',
  inputs: RunInputs,
  notebook: string
): number | undefined {
  try {
    return startRun(runtime, cells, moduleUrlByPackage, admission, inputs);
  } catch (error) {
    console.error(`The runtime refused a run of ${notebook}.`, error);
    return undefined;
  }
}

/** A run with nothing held, imported or attached takes the options it always did, so it's unchanged. */
function startRun(
  runtime: RuntimeHost,
  cells: readonly RunCell[],
  moduleUrlByPackage: ReadonlyMap<string, string>,
  admission: 'near' | 'all',
  inputs: RunInputs
): number {
  const options = computeRunOptions(cells, admission, inputs);
  if (options === undefined) {
    return runtime.run(cells, moduleUrlByPackage);
  }
  return runtime.run(cells, moduleUrlByPackage, options);
}

/** Only the options a run has, so a run without one never names it. */
function computeRunOptions(
  cells: readonly RunCell[],
  admission: 'near' | 'all',
  {dependencies, files, satOut, execute}: RunInputs
): Parameters<RuntimeHost['run']>[2] | undefined {
  const options: {
    heldCells?: string[];
    execute?: readonly string[];
    dependencies?: RunDependencies;
    files?: Readonly<Record<string, string>>;
  } = {};
  if (admission === 'near') {
    options.heldCells = cells.map(cell => cell.name);
  } else if (satOut.length > 0) {
    options.heldCells = [...satOut];
  }
  if (execute !== undefined) {
    options.execute = execute;
  }
  if (dependencies !== undefined) {
    options.dependencies = dependencies;
  }
  if (files !== undefined && Object.keys(files).length > 0) {
    options.files = files;
  }
  return Object.keys(options).length === 0 ? undefined : options;
}

/**
 * Lets the reruns a reader's act sets off speak. The announcer loads apart from a reader page's first
 * load, and is there by the time a reader acts, as it loads while the page's first run starts.
 * @sideEffect Updates the page's run announcer.
 */
function noteAct(runs: RunStore): void {
  withRunAnnouncer(runs, announcer => announcer.noteAct());
}
