/*
 * The runtime's side of R: a lane whose Worker runs webR, so a notebook with no R never loads it.
 */

import {createWorkerLane} from '#/sandbox/workerLane.ts';
import type {LaneEvents, RLane} from '#/sandbox/workerLane.ts';

/*
 * Constants.
 */

/**
 * A name an R cell can share: a syntactic R name, or any other a definition names in backticks, which
 * a module exports as a string.
 */
const SHARED_NAME_PATTERN = /^[^`\p{Cc}]+$/u;

/** @sideEffect The lane starts its Worker on its first run. */
export function createRLane(events: LaneEvents, openRuntimeFilesPort?: () => MessagePort | undefined): RLane {
  return createWorkerLane(
    {
      startWorker: () =>
        new Worker(new URL('./rWorker.ts', import.meta.url), {type: 'module', credentials: 'omit'}),
      disposal: 'close',
      languageName: 'R',
      sharedNamePattern: SHARED_NAME_PATTERN,
      packageEcosystem: 'cran',
      rQuestions: 'supported',
      openRuntimeFilesPort
    },
    events
  );
}
