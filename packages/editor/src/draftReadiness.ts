import type {DiagramGate} from '#/diagramChecks.ts';
import type {CellRun, NotebookRun} from '#/runStates.ts';
import type {DraftCheckReadiness, DraftRunReadiness} from '#/types/draftActions.ts';

/*
 * Types.
 */

export type DraftObservation = {
  readonly revision: number;
  readonly settled:
    | {
        readonly revision: number;
        readonly check: Exclude<DraftCheckReadiness, {kind: 'checking'}>;
        readonly names: readonly string[];
        readonly blockedReason: string | undefined;
        readonly signatureByCell: ReadonlyMap<string, string> | undefined;
      }
    | undefined;
  readonly preparing: boolean;
  readonly admission:
    | {
        readonly revision: number;
        readonly frameKey: number;
        /** The complete executable program, in notebook order. */
        readonly signatureByCell: ReadonlyMap<string, string>;
        readonly runId: number;
        readonly scope: 'near' | 'all';
        readonly previous: ReadonlyMap<string, CellRun>;
      }
    | undefined;
  readonly frameKey: number;
};

type Admission = NonNullable<DraftObservation['admission']>;
type RunResult = 'pending' | 'partial' | 'full';

/*
 * Constants.
 */

const NO_CELL_NAMES: readonly string[] = [];

export const INITIAL_DRAFT_OBSERVATION: DraftObservation = {
  revision: 0,
  settled: undefined,
  preparing: false,
  admission: undefined,
  frameKey: 0
};

/*
 * Helpers.
 */

export function deriveDraftReadiness(
  observation: DraftObservation,
  run: NotebookRun,
  frameKey: number,
  diagrams: DiagramGate
): {
  readonly check: DraftCheckReadiness;
  readonly run: DraftRunReadiness;
} {
  const settled = readSettledCheck(observation);
  const currentAdmission = readCurrentAdmission(observation, frameKey);
  const names = currentAdmission?.signatureByCell.keys() ?? settled?.names ?? NO_CELL_NAMES;
  const result = readRunResult(currentAdmission, run);
  const running: string[] = [];
  const failed: string[] = [];
  const skipped: string[] = [];
  const unrun: string[] = [];
  for (const name of names) {
    switch (readStatus(name, run, currentAdmission, result)) {
      case 'running':
        running.push(name);
        break;
      case 'failed':
        failed.push(name);
        break;
      case 'skipped':
        skipped.push(name);
        break;
      case 'idle':
        unrun.push(name);
        break;
      case 'finished':
        break;
    }
  }
  return {
    check: combineChecks(settled?.check, diagrams),
    run: {
      freshness: computeFreshness(observation.admission, currentAdmission),
      isPreparing: observation.preparing || result === 'pending',
      running,
      failed,
      skipped,
      unrun,
      uncaught: run.uncaught,
      blockedReason: settled?.blockedReason
    }
  };
}

/**
 * The compiler's check with the diagrams' joined to it. Neither reads as checked before the other has
 * answered for the text as it stands, so a publish can't slip through between them.
 */
function combineChecks(
  compiled: Exclude<DraftCheckReadiness, {kind: 'checking'}> | undefined,
  diagrams: DiagramGate
): DraftCheckReadiness {
  if (compiled === undefined) {
    return {kind: 'checking'};
  }
  if (compiled.kind === 'crashed') {
    return compiled;
  }
  if (diagrams.kind === 'crashed') {
    return {kind: 'crashed', cause: 'diagram-check', message: diagrams.message};
  }
  if (diagrams.kind === 'checking') {
    return diagrams;
  }
  return {
    ...compiled,
    errorCount: compiled.errorCount + diagrams.errorCount,
    isEveryErrorATypeError: compiled.isEveryErrorATypeError && diagrams.errorCount === 0
  };
}

function computeFreshness(
  admission: Admission | undefined,
  current: Admission | undefined
): DraftRunReadiness['freshness'] {
  if (admission === undefined) {
    return 'unrun';
  }
  return current === undefined ? 'stale' : 'current';
}

function readSettledCheck(observation: DraftObservation): DraftObservation['settled'] {
  const settled = observation.settled;
  return settled?.revision === observation.revision ? settled : undefined;
}

function readCurrentAdmission(observation: DraftObservation, frameKey: number): Admission | undefined {
  const admission = observation.admission;
  if (admission === undefined) {
    return undefined;
  }
  if (admission.frameKey !== frameKey) {
    return undefined;
  }
  if (
    admission.revision !== observation.revision &&
    !checkIsSameProgram(admission, readSettledCheck(observation))
  ) {
    return undefined;
  }
  return admission;
}

/** Text-only edits keep a run only after the checker confirms the same complete program. */
function checkIsSameProgram(admission: Admission, settled: DraftObservation['settled']): boolean {
  const signatures = settled?.signatureByCell;
  if (
    settled?.blockedReason !== undefined ||
    signatures === undefined ||
    signatures.size !== admission.signatureByCell.size
  ) {
    return false;
  }
  const admitted = admission.signatureByCell.keys();
  for (const [name, signature] of signatures) {
    if (admitted.next().value !== name || admission.signatureByCell.get(name) !== signature) {
      return false;
    }
  }
  return true;
}

/** Full completion validates cached outputs. Held cells still need a successful completion. */
function readRunResult(admission: Admission | undefined, run: NotebookRun): RunResult {
  if (admission === undefined) {
    return 'partial';
  }
  if (run.pendingRunId === admission.runId) {
    return 'pending';
  }
  return admission.scope === 'all' ? 'full' : 'partial';
}

function readStatus(
  name: string,
  run: NotebookRun,
  admission: Admission | undefined,
  result: RunResult
): CellRun['status'] {
  const cell = run.cells.get(name);
  if (admission === undefined || cell === undefined) {
    return 'idle';
  }
  if (
    cell.status === 'finished' &&
    (cell.outdated !== undefined ||
      run.lastRunSignatureByCell.get(name) !== admission.signatureByCell.get(name))
  ) {
    return 'idle';
  }
  if (result === 'full') {
    return cell.status;
  }
  return readPartialStatus(cell, admission.previous.get(name));
}

function readPartialStatus(cell: CellRun, previous: CellRun | undefined): CellRun['status'] {
  if (cell.status === 'finished') {
    return cell.completedRevision > (previous?.completedRevision ?? 0) ? 'finished' : 'idle';
  }
  return cell === previous ? 'idle' : cell.status;
}
