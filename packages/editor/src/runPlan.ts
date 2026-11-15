import {checkStopsRun, listStoppedCells} from '@typerionlabs/compiler';
import type {BuiltNotebook, CompileProblem} from '@typerionlabs/compiler';
import type {CheckOutcome} from '@typerionlabs/compiler/browser';
import type {Cell, Notebook} from '@typerionlabs/format';
import type {RunCell, RunDependencies} from '@typerionlabs/runtime';

import {checkIsTypeCheckerCode} from '#/cellProblems.ts';
import {readCranPins} from '#/lib/cranPins.ts';
import {listRunCellImports} from '#/runCellImports.ts';
import {computeRuntimeDependencies} from '#/runtimeDependencies.ts';

/*
 * Types.
 */

/**
 * The cells a run is asked for: every cell, or some, beside what each cell last ran with, from the
 * plan's `signatureByCell`.
 */
export type RunTargets =
  | 'every cell'
  | {readonly cells: readonly string[]; readonly lastRunSignatureByCell: ReadonlyMap<string, string>};

/** A checked complete manifest and its execution and hold metadata. */
export type RunAdmission = {
  /** The complete manifest, in notebook order, with the cells that sit out. */
  readonly cells: readonly RunCell[];
  readonly moduleUrlByPackage: ReadonlyMap<string, string>;
  /** The imported notebooks the build captured, or `undefined` when the cells import none. */
  readonly imports: RunDependencies | undefined;
  /** The cells the run evaluates, in notebook order. */
  readonly executed: readonly string[];
  /** The manifest's cells that sit out, held there so they keep their controls and picks. */
  readonly satOut: readonly string[];
  /** Each cell sitting out for another's errors, by the nearest erring cell above it that it reads. */
  readonly waitingOnByCell: ReadonlyMap<string, string>;
  /** What each cell runs with, which a later run compares to find the cells that changed. */
  readonly signatureByCell: ReadonlyMap<string, string>;
};

/** What a run sends, or why it can't start. */
export type RunPlan =
  | ({readonly kind: 'run'} & RunAdmission)
  | {
      readonly kind: 'blocked';
      readonly reason: string;
      /** Errors that leave nothing to run, or a cell that imports one below it, and the cells at fault. */
      readonly cause?: {
        readonly kind: 'type-errors' | 'import-order';
        readonly cellNames: readonly string[];
      };
      /** Preserves held owners even when no body can execute. */
      readonly admission?: RunAdmission;
    };

type RunSelection = Pick<
  Extract<RunPlan, {readonly kind: 'run'}>,
  'executed' | 'satOut' | 'waitingOnByCell' | 'signatureByCell'
>;

/*
 * Constants.
 */

/** Why a run can't start, by whether a type checker found every error that stopped it. */
const BLOCKED_REASONS = {
  types: 'The notebook has type errors. Fix them to run it.',
  other: 'The notebook has errors. Fix them to run it.'
} as const;

const CELL_PREFIX = 'cell:';

const UPWARD_IMPORT_CODE = 'import-from-below';

/*
 * Helpers.
 */

/**
 * Plans a run of `targets`: the targets, every cell above them they read that changed or never ran,
 * and every cell that reads those, in notebook order. A cell whose own errors stop it sits out with
 * every cell that reads it, and the rest runs. Blocks only when errors leave nothing to run, or when a
 * cell imports one below it. `imports` says whether the run takes the notebooks the build captured,
 * which the reader doesn't yet.
 */
export function planRun(
  outcome: CheckOutcome,
  notebook: Notebook,
  imports: 'captured' | 'left out',
  targets: RunTargets
): RunPlan {
  if (outcome.kind === 'crashed') {
    return {kind: 'blocked', reason: `The notebook couldn’t be checked, so it can’t run: ${outcome.message}`};
  }
  if (outcome.kind === 'unanswered') {
    return {kind: 'blocked', reason: outcome.message};
  }
  const {built, problems} = outcome.result;
  if (built === undefined) {
    return {kind: 'blocked', reason: describeRunStop(problems)};
  }
  const upward = listUpwardImports(notebook, problems);
  if (upward.length > 0) {
    return {
      kind: 'blocked',
      reason: describeRunStop(problems),
      cause: {kind: 'import-order', cellNames: upward}
    };
  }
  return computeCheckedRun({built, problems, notebook, imports, targets});
}

/** Why a notebook's errors keep it from running, as a blocked run and a refused reader say it. */
export function describeRunStop(problems: readonly CompileProblem[]): string {
  const errors = problems.filter(problem => problem.severity === 'error');
  if (errors.every(problem => checkIsTypeCheckerCode(problem.code))) {
    return BLOCKED_REASONS.types;
  }
  return BLOCKED_REASONS.other;
}

/**
 * The cells edited after the edit counted `startedAt`, which a run that waited for its check doesn't
 * hold, from each cell's count at its last edit.
 */
export function listCellsEditedSince(
  lastEditByCell: ReadonlyMap<string, number>,
  startedAt: number
): readonly string[] {
  return [...lastEditByCell].flatMap(([cellName, count]) => (count > startedAt ? [cellName] : []));
}

/** Retains unfinished owners and their readers without discarding the complete manifest. */
export function holdFrozenRuns(plan: RunAdmission, frozen: ReadonlySet<string>): RunAdmission {
  if (frozen.size === 0) {
    return plan;
  }
  const order = plan.cells.map(cell => cell.name);
  const reads = new Map(plan.cells.map(cell => [cell.name, listCellReads(cell)]));
  const readImports = (name: string): readonly string[] => reads.get(name) ?? [];
  const stopped = new Set([...plan.satOut, ...order.filter(name => frozen.has(name))]);
  const sittingOut = collectClosure([...stopped], name =>
    order.filter(candidate => readImports(candidate).includes(name))
  );
  const waitingOnByCell = new Map(plan.waitingOnByCell);
  for (const name of sittingOut) {
    if (stopped.has(name)) {
      continue;
    }
    const blocker = findNearestStopped(name, order, readImports, stopped);
    if (blocker !== undefined) {
      waitingOnByCell.set(name, blocker);
    }
  }
  return {
    ...plan,
    executed: plan.executed.filter(name => !sittingOut.has(name)),
    satOut: order.filter(name => sittingOut.has(name)),
    waitingOnByCell
  };
}

function listUpwardImports(notebook: Notebook, problems: readonly CompileProblem[]): readonly string[] {
  const names = new Set(
    problems.flatMap(problem =>
      problem.kind === 'cell' && problem.code === UPWARD_IMPORT_CODE && checkStopsRun(problem)
        ? [problem.cell]
        : []
    )
  );
  return notebook.cells.flatMap(cell => (names.has(cell.name) ? [cell.name] : []));
}

function computeCheckedRun({
  built,
  problems,
  notebook,
  imports,
  targets
}: {
  built: BuiltNotebook;
  problems: readonly CompileProblem[];
  notebook: Notebook;
  imports: 'captured' | 'left out';
  targets: RunTargets;
}): RunPlan {
  const cranPins = readCranPins(notebook);
  if (cranPins.kind === 'refused') {
    return {kind: 'blocked', reason: cranPins.reason};
  }
  const packages = cranPins.pins;
  const stopped = listStoppedCells(problems);
  const cells = notebook.cells.flatMap((cell): readonly RunCell[] => {
    if (cell.language === 'r') {
      return [{name: cell.name, language: 'r', source: cell.source, packages}];
    }
    return computeRunCell(cell, built, stopped);
  });
  const selection = selectRunCells(notebook, cells, built, stopped, targets);
  const captured =
    imports === 'left out' || built.dependencies === undefined
      ? undefined
      : computeRuntimeDependencies(built.dependencies, cells);
  if (captured?.kind === 'refused') {
    if (selection.kind === 'blocked') {
      return {
        kind: 'blocked',
        reason: describeRunStop(problems),
        cause: {kind: 'type-errors', cellNames: selection.cellNames}
      };
    }
    return {kind: 'blocked', reason: captured.reason};
  }
  const plan = {
    cells,
    moduleUrlByPackage: built.moduleUrlByPackage,
    ...selection.plan,
    imports: captured?.dependencies
  };
  if (selection.kind === 'blocked') {
    return {
      kind: 'blocked',
      reason: describeRunStop(problems),
      cause: {kind: 'type-errors', cellNames: selection.cellNames},
      admission: plan
    };
  }
  return {kind: 'run', ...plan};
}

/**
 * Which cells run, and which sit out for errors. A stopped cell counts as changed, whatever it last ran
 * with, so the cells that read it always sit out with it.
 */
function selectRunCells(
  notebook: Notebook,
  cells: readonly RunCell[],
  built: BuiltNotebook,
  stopped: ReadonlySet<string>,
  targets: RunTargets
):
  | {readonly kind: 'run'; readonly plan: RunSelection}
  | {readonly kind: 'blocked'; readonly cellNames: readonly string[]; readonly plan: RunSelection} {
  const order = notebook.cells.map(cell => cell.name);
  const importsByCell = new Map(cells.map(cell => [cell.name, listCellReads(cell)] as const));
  const readImports = (name: string): readonly string[] => importsByCell.get(name) ?? [];
  const readImporters = (name: string): readonly string[] =>
    order.filter(candidate => readImports(candidate).includes(name));
  const signatureByCell = computeSignatures(cells, built);
  const asked = targets === 'every cell' ? order : targets.cells;
  const lastRun = targets === 'every cell' ? undefined : targets.lastRunSignatureByCell;
  const checkIsStale = (name: string): boolean =>
    stopped.has(name) || lastRun?.get(name) !== signatureByCell.get(name);
  const upstream = collectClosure(asked, readImports);
  const seeds = [...asked, ...[...upstream].filter(checkIsStale)];
  const included = collectClosure(seeds, readImporters);
  const erring = order.filter(name => included.has(name) && stopped.has(name));
  const sittingOut = collectClosure(erring, readImporters);
  const executed = cells.flatMap(cell =>
    included.has(cell.name) && !sittingOut.has(cell.name) ? [cell.name] : []
  );
  const waitingOnByCell = new Map(
    order.flatMap(name => {
      if (!sittingOut.has(name) || stopped.has(name)) {
        return [];
      }
      const blocker = findNearestStopped(name, order, readImports, stopped);
      return blocker === undefined ? [] : [[name, blocker] as const];
    })
  );
  const plan = {
    executed,
    satOut: cells.flatMap(cell => (sittingOut.has(cell.name) ? [cell.name] : [])),
    waitingOnByCell,
    signatureByCell
  };
  if (executed.length === 0 && erring.length > 0) {
    return {kind: 'blocked', cellNames: erring, plan};
  }
  return {kind: 'run', plan};
}

/** The cells of this notebook a run cell reads, by name. */
function listCellReads(cell: RunCell): readonly string[] {
  return listRunCellImports(cell).flatMap(specifier =>
    specifier.startsWith(CELL_PREFIX) ? [specifier.slice(CELL_PREFIX.length)] : []
  );
}

/**
 * The stopped cell `name` reads, directly or through others, that sits nearest above it in notebook
 * order, which is the one its author most likely just edited.
 */
function findNearestStopped(
  name: string,
  order: readonly string[],
  readImports: (name: string) => readonly string[],
  stopped: ReadonlySet<string>
): string | undefined {
  const reached = collectClosure(readImports(name), readImports);
  return order.findLast(candidate => reached.has(candidate) && stopped.has(candidate));
}

/**
 * What each cell runs with: its code, its view's shell, and what it imports from outside the notebook,
 * a package's exact URL or an imported notebook's snapshot. A Python or R cell has its packages in place
 * of what it imports.
 */
function computeSignatures(cells: readonly RunCell[], built: BuiltNotebook): ReadonlyMap<string, string> {
  const snapshotByModule = readSnapshotsByModule(built.dependencies);
  const readImported = (specifier: string): string => {
    const module = built.dependencies?.imports.get(specifier) ?? specifier;
    return built.moduleUrlByPackage.get(specifier) ?? snapshotByModule.get(module) ?? specifier;
  };
  return new Map(
    cells.map(cell => {
      if ('kind' in cell) {
        return [cell.name, JSON.stringify([cell.kind])] as const;
      }
      const imported = listRunCellImports(cell)
        .filter(specifier => !specifier.startsWith(CELL_PREFIX))
        .map(readImported);
      if ('javascript' in cell) {
        const shell = [cell.viewShell?.html, cell.viewShell?.css];
        return [cell.name, JSON.stringify([cell.javascript, shell, imported])] as const;
      }
      return [cell.name, JSON.stringify([cell.source, cell.packages ?? null, imported])] as const;
    })
  );
}

/** Each module an imported notebook owns, by the snapshot of the notebook it belongs to. */
function readSnapshotsByModule(dependencies: BuiltNotebook['dependencies']): ReadonlyMap<string, string> {
  return new Map(
    (dependencies?.notebooks ?? []).flatMap(owner =>
      [owner.entryModule, ...owner.moduleByCell.values()].map(
        module => [module, owner.snapshot.sha256] as const
      )
    )
  );
}

/** The starting names plus everything reachable from them through `readNext`. */
function collectClosure(
  start: readonly string[],
  readNext: (name: string) => readonly string[]
): Set<string> {
  const reached = new Set<string>();
  const pending = [...start];
  while (pending.length > 0) {
    const name = pending.pop();
    if (name === undefined || reached.has(name)) {
      continue;
    }
    reached.add(name);
    pending.push(...readNext(name));
  }
  return reached;
}

/** Built SQL retains the same import graph and view shell as other compiled cells. */
function computeRunCell(cell: Cell, built: BuiltNotebook, stopped: ReadonlySet<string>): readonly RunCell[] {
  if (cell.language === 'py') {
    return [{name: cell.name, language: 'python', source: cell.source, packages: built.pythonPackages}];
  }
  const javascript = built.javascriptByCell.get(cell.name);
  // Text without live values has no module. An unreadable emitted module has a stopping problem.
  if (javascript === undefined && cell.language === 'md' && !stopped.has(cell.name)) {
    return [];
  }
  if (javascript === undefined) {
    if (!stopped.has(cell.name)) {
      throw new Error(`Compiled cell ${cell.name} has neither JavaScript nor a run-stopping problem.`);
    }
    return [{name: cell.name, kind: 'held', viewShell: cell.shell}];
  }
  if (cell.language === 'sql') {
    return [{name: cell.name, language: 'sql', javascript, viewShell: cell.shell}];
  }
  return [{name: cell.name, javascript, viewShell: cell.shell}];
}
