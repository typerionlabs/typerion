import type {Cell} from '@typerionlabs/format';
import type {listTextPlaceholders} from '@typerionlabs/format/cells';
import type {ControlValue, RunCell, RunDependencies, RuntimeHost, TableMatch} from '@typerionlabs/runtime';

import type {PickOutcome} from '#/DataTable.tsx';
import {computeImportSpellings} from '#/importSpellings.ts';
import {
  pickTableMatch,
  pickTableRows,
  prepareRunSources,
  readNextPickRevision,
  sendControlValue
} from '#/runStates.ts';
import type {NotebookRun, RunSources} from '#/runStates.ts';
import type {RunStore} from '#/runStore.ts';
import type {PreparedTextTemplate} from '#/textTemplate.ts';
import type {useNotebookRuntime} from '#/useNotebookRuntime.ts';

/*
 * Constants.
 */

const NO_TEXT_EXPRESSIONS: readonly string[] = [];

/**
 * What the page says when the runtime refuses a run the editor built. Only a fault in Typerion makes
 * one, so it names no cell and asks only for what fixes a stuck runtime.
 */
const REFUSED_RUN =
  'This notebook couldn’t start running. It’s a fault in Typerion. Reload the page and run it again.';

/**
 * Admits a complete program and captures its text before any native result can arrive. A run the
 * runtime refuses starts nothing and says so on the page, with the runtime's own reason in the console
 * beside `notebook`, which names the notebook there.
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
  notebook: string
): number | undefined {
  const runtime = session.runtimeRef.current;
  if (runtime === undefined) {
    throw new Error('The notebook runtime is unavailable.');
  }
  const runId = tryStartRun(runtime, cells, moduleUrlByPackage, admission, dependencies, notebook);
  if (runId === undefined) {
    session.runs.update(current => ({...current, uncaught: REFUSED_RUN}));
    return undefined;
  }
  const spellings = dependencies === undefined ? undefined : computeImportSpellings(dependencies);
  session.runs.update(current => prepareRunSources(current, runId, sources, spellings));
  return runId;
}

/*
 * Helpers.
 */

/** @sideEffect Sends admitted input to the runtime before showing the move. */
export function changeReaderControl(
  runtime: RuntimeHost | undefined,
  runs: RunStore,
  cellName: string,
  controlId: number,
  value: ControlValue
): void {
  if (runtime === undefined) {
    throw new Error('The notebook runtime is unavailable.');
  }
  runtime.setControl(cellName, controlId, value);
  runs.update(current => sendControlValue(current, cellName, controlId, value));
}

/** @sideEffect Admits table picks before showing them, retaining a refused selection. */
export function pickRows(
  runtime: RuntimeHost | undefined,
  runs: RunStore,
  cellName: string,
  rowIds: readonly string[]
): PickOutcome {
  const revision = readNextPickRevision(runs.read(), cellName);
  try {
    runtime?.setTableSelection(cellName, rowIds, revision);
  } catch {
    return 'refused';
  }
  runs.update(current => pickTableRows(current, cellName, rowIds, revision));
  return 'sent';
}

/** @sideEffect Admits a table match before showing it, retaining a refused selection. */
export function matchRows(
  runtime: RuntimeHost | undefined,
  runs: RunStore,
  cellName: string,
  match: TableMatch
): PickOutcome {
  const revision = readNextPickRevision(runs.read(), cellName);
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
  const sources = new Map<string, {readonly source: string; readonly expressions: readonly string[]}>();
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
    sources.set(cell.name, {source: cell.source, expressions});
  }
  return sources;
}

/** @sideEffect Starts a run, or logs the runtime's refusal of it with `notebook`. */
function tryStartRun(
  runtime: RuntimeHost,
  cells: readonly RunCell[],
  moduleUrlByPackage: ReadonlyMap<string, string>,
  admission: 'near' | 'all',
  dependencies: RunDependencies | undefined,
  notebook: string
): number | undefined {
  try {
    return startRun(runtime, cells, moduleUrlByPackage, admission, dependencies);
  } catch (error) {
    console.error(`The runtime refused a run of ${notebook}.`, error);
    return undefined;
  }
}

/** A run with nothing imported takes the options it always did, so a run without imports is unchanged. */
function startRun(
  runtime: RuntimeHost,
  cells: readonly RunCell[],
  moduleUrlByPackage: ReadonlyMap<string, string>,
  admission: 'near' | 'all',
  dependencies: RunDependencies | undefined
): number {
  const heldCells = cells.map(cell => cell.name);
  if (admission === 'all' && dependencies === undefined) {
    return runtime.run(cells, moduleUrlByPackage);
  }
  if (admission === 'all') {
    return runtime.run(cells, moduleUrlByPackage, {dependencies});
  }
  if (dependencies === undefined) {
    return runtime.run(cells, moduleUrlByPackage, {heldCells});
  }
  return runtime.run(cells, moduleUrlByPackage, {heldCells, dependencies});
}
