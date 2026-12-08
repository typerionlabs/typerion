/*
 * Which recorded results a reader's moves have put out of date. A cell the page hasn't run yet shows
 * its recorded result, made with the recorded inputs, until its own run replaces it. Reading each
 * cell's imports needs the source parser, so a reader page loads this only once a reader moves an input.
 */

import type {ControlDescriptor, RunCell} from '@typerionlabs/runtime';

import {checkAreSameChanges} from '#/resultFreshness.ts';
import {collectClosure, listCellReads} from '#/runHolds.ts';
import type {CellRun, NotebookRun} from '#/runStates.ts';
import type {RunStore} from '#/runStore.ts';

/*
 * Types.
 */

/** Each cell in notebook order, with every cell its result depends on, itself included. */
export type InputGraph = {
  readonly order: readonly string[];
  readonly inputsByCell: ReadonlyMap<string, ReadonlySet<string>>;
};

/**
 * How a reader moved a cell's inputs. Controls and clocks change the cell's own result too. Picked
 * rows only change what reads them.
 */
type Move = {readonly name: string; readonly by: 'controls' | 'clock' | 'picks'};

/*
 * Helpers.
 */

/**
 * Marks each recorded result whose inputs a reader moved, and clears the mark once a live run replaces
 * it or the inputs return to their recorded values.
 * @sideEffect Subscribes to `runs` and updates it until the returned function stops it.
 */
export async function trackChangedInputs(
  runs: RunStore,
  cells: readonly RunCell[],
  recorded: NotebookRun
): Promise<() => void> {
  const graph = await computeInputGraph(cells);
  const played = new Set<string>();
  const mark = (): void => {
    notePlayedClocks(runs.read(), played);
    runs.update(run => markChangedInputs(run, recorded, graph, played));
  };
  mark();
  return runs.subscribe(mark);
}

/** The cells each cell's result depends on, through every cell it imports. */
export async function computeInputGraph(cells: readonly RunCell[]): Promise<InputGraph> {
  const reads = new Map(
    await Promise.all(cells.map(async cell => [cell.name, await listCellReads(cell)] as const))
  );
  const readImports = (name: string): readonly string[] => reads.get(name) ?? [];
  return {
    order: cells.map(cell => cell.name),
    inputsByCell: new Map(cells.map(cell => [cell.name, collectClosure([cell.name], readImports)]))
  };
}

/**
 * `run` with each recorded result naming the moved cells it depends on. A clock in `played` has moved
 * for good, since its time changed even once it stops.
 */
export function markChangedInputs(
  run: NotebookRun,
  recorded: NotebookRun,
  graph: InputGraph,
  played: ReadonlySet<string>
): NotebookRun {
  const moved = graph.order.flatMap(name => {
    const by = readMove(name, run.cells.get(name), recorded.cells.get(name), played);
    return by === undefined ? [] : [{name, by}];
  });
  let marked: Map<string, CellRun> | undefined;
  for (const [name, cell] of run.cells) {
    const outdated = cell.hasRecordedResult
      ? describeMovedInputs(name, graph.inputsByCell.get(name), moved)
      : undefined;
    if (!checkAreSameChanges(outdated, cell.outdated)) {
      (marked ??= new Map(run.cells)).set(name, {...cell, outdated});
    }
  }
  return marked === undefined ? run : {...run, cells: marked};
}

/** @sideEffect Adds each playing clock to `played`. */
function notePlayedClocks(run: NotebookRun, played: Set<string>): void {
  for (const [name, cell] of run.cells) {
    for (const control of cell.controls) {
      if (control.kind === 'play' && control.isPlaying) {
        played.add(computeControlKey(name, control.id));
      }
    }
  }
}

function readMove(
  name: string,
  cell: CellRun | undefined,
  recorded: CellRun | undefined,
  played: ReadonlySet<string>
): Move['by'] | undefined {
  if (cell === undefined) {
    return undefined;
  }
  const hasMovedControls = cell.controls.some(control =>
    checkIsMovedControl(
      control,
      recorded?.controls.find(candidate => candidate.id === control.id)
    )
  );
  if (hasMovedControls) {
    return 'controls';
  }
  if (
    cell.controls.some(control => control.kind === 'play' && played.has(computeControlKey(name, control.id)))
  ) {
    return 'clock';
  }
  return cell.picks.rowIds.length > 0 || cell.picks.match !== undefined ? 'picks' : undefined;
}

/** A control the record never drew has no recorded value to differ from. */
function checkIsMovedControl(control: ControlDescriptor, recorded: ControlDescriptor | undefined): boolean {
  if (control.kind === 'play' || recorded === undefined || recorded.kind === 'play') {
    return false;
  }
  return JSON.stringify(control.value) !== JSON.stringify(recorded.value);
}

function describeMovedInputs(
  cellName: string,
  inputs: ReadonlySet<string> | undefined,
  moved: readonly Move[]
): CellRun['outdated'] {
  const changed = moved.filter(
    move => inputs?.has(move.name) === true && (move.by !== 'picks' || move.name !== cellName)
  );
  return changed.length === 0
    ? undefined
    : changed.map(move => ({
        name: move.name,
        kind: move.by === 'clock' ? ('clock' as const) : ('changed' as const)
      }));
}

function computeControlKey(cellName: string, controlId: number): string {
  return `${cellName}#${controlId}`;
}
