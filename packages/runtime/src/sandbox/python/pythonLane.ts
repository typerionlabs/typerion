/*
 * The runtime's side of Python: a lane whose Worker runs Pyodide, so a notebook with no Python never
 * loads it.
 */

import {LANGUAGES, LANGUAGE_NAMES} from '@typerionlabs/format/languages';
import type {PythonPackageEnvironment} from '@typerionlabs/python';

import {type ExecutionCell, type RerunCause, planRerun} from '#/sandbox/cellModules.ts';
import {pythonDiagnostics} from '#/sandbox/python/pythonDiagnostics.ts';
import {createWorkerLane} from '#/sandbox/workerLane.ts';
import type {ChartLane, LaneEvents} from '#/sandbox/workerLane.ts';
import type {RunCell} from '#/schemas/messages.ts';

/*
 * Constants.
 */

/** A name Python can share, which a module can export as it is. */
const IDENTIFIER_PATTERN = /^[\p{ID_Start}_][\p{ID_Continue}]*$/u;

/** @sideEffect The lane starts its Worker on its first run. */
export function createPythonLane(
  events: LaneEvents,
  openRuntimeFilesPort?: () => MessagePort | undefined
): ChartLane {
  return createWorkerLane(
    {
      startWorker: () => {
        const worker = new Worker(new URL('./pythonWorker.ts', import.meta.url), {
          type: 'module',
          credentials: 'omit'
        });
        pythonDiagnostics?.workerCreated(worker);
        return worker;
      },
      disposal: 'terminate',
      languageName: LANGUAGE_NAMES.py.name,
      sharedNamePattern: IDENTIFIER_PATTERN,
      packageEcosystem: undefined,
      chartRedraw: 'supported',
      openRuntimeFilesPort
    },
    events
  );
}

/*
 * Helpers.
 */

/** A replaced Python environment also invalidates every cell that reads it. */
export function computePythonReaders(steps: readonly (RunCell & ExecutionCell)[]): ReadonlySet<string> {
  const targets = new Map<string, RerunCause>();
  for (const step of steps) {
    if (checkIsPythonCell(step)) {
      targets.set(step.name, 'change');
    }
  }
  return planRerun(steps, targets, () => false).toRun;
}

/** Wheel digests distinguish replacements that reuse a package name and version. */
export function computePythonPackageKey(cells: readonly RunCell[]): string | undefined {
  let pins: Set<string> | undefined;
  for (const cell of cells) {
    const environment = readPythonEnvironment(cell);
    if (environment !== undefined) {
      pins = mergePythonWheelKeys(pins, environment.wheels);
    }
  }
  return pins === undefined ? undefined : JSON.stringify([...pins].sort());
}

function readPythonEnvironment(cell: RunCell): PythonPackageEnvironment | undefined {
  return checkIsPythonCell(cell) ? cell.packages : undefined;
}

/** @sideEffect Unions immutable wheel identities across the admitted Python cells. */
function mergePythonWheelKeys(
  pins: Set<string> | undefined,
  wheels: PythonPackageEnvironment['wheels']
): Set<string> | undefined {
  for (const {name, version, sha256} of wheels) {
    pins ??= new Set();
    pins.add(JSON.stringify([name, version, sha256]));
  }
  return pins;
}

function checkIsPythonCell(
  cell: RunCell
): cell is Extract<RunCell, {readonly language: typeof LANGUAGES.py.runtimeName}> {
  return 'language' in cell && cell.language === LANGUAGES.py.runtimeName;
}
