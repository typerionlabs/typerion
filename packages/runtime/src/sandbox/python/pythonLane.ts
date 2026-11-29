/*
 * The runtime's side of Python: a lane whose Worker runs Pyodide, so a notebook with no Python never
 * loads it.
 */

import {pythonDiagnostics} from '#/sandbox/python/pythonDiagnostics.ts';
import {createWorkerLane} from '#/sandbox/workerLane.ts';
import type {ChartLane, LaneEvents} from '#/sandbox/workerLane.ts';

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
      languageName: 'Python',
      sharedNamePattern: IDENTIFIER_PATTERN,
      packageEcosystem: undefined,
      chartRedraw: 'supported',
      openRuntimeFilesPort
    },
    events
  );
}
