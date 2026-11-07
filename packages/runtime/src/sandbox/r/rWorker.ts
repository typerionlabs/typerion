/*
 * Runs R cells in webR, off the runtime's thread, so R never holds up the page. webR loads on the
 * first cell, and runs R in a Worker of its own, which ends with this one.
 */

import {listRExports} from '@typerionlabs/format/cells';

import {answerLaneRuns, postLaneReply} from '#/sandbox/laneWorker.ts';
import {truncateEntry} from '#/sandbox/logQueue.ts';
import {installRPackages} from '#/sandbox/r/rInstall.ts';
import {readPrintedEntries, readRunOutcome} from '#/sandbox/r/rOutput.ts';
import type {RPrinted} from '#/sandbox/r/rOutput.ts';
import RUN_CELL from '#/sandbox/r/runCell.R?raw';
import {writeRInputs, writeRLiteral} from '#/sandbox/r/rValues.ts';
import type {RJsNode} from '#/sandbox/r/rValues.ts';
import {loadWebR} from '#/sandbox/r/webR.ts';
import type {WebR} from '#/sandbox/r/webR.ts';
import type {LaneReply, LaneRunRequest} from '#/sandbox/workerLane.ts';
import {MAX_ERROR_LENGTH, MAX_LOG_ENTRIES} from '#/schemas/messages.ts';

/*
 * Constants.
 */

const RUN_CALL = '.typerion$run(code, namespace, exports_code, inputs_code, live_code)';

/*
 * Script.
 */

const loaded: {r: Promise<WebR> | undefined} = {r: undefined};
const lifetime = new AbortController();

answerLaneRuns(runCell, dropCell, lifetime);

/*
 * Helpers.
 */

/** @sideEffect Forgets a dropped namespace without loading an unused language. */
async function dropCell(request: {readonly modulePath: string}): Promise<void> {
  if (loaded.r === undefined) {
    return;
  }
  const webR = await loaded.r;
  lifetime.signal.throwIfAborted();
  await webR.evalRVoid(`.typerion$drop(${writeRLiteral(request.modulePath)})`);
}

/** @sideEffect Loads webR and the cell's packages, runs the cell, and posts its printing and packages. */
async function runCell(request: LaneRunRequest): Promise<LaneReply> {
  try {
    const webR = await readWebR();
    lifetime.signal.throwIfAborted();
    const packageFailure = await installPackages(webR, request);
    return packageFailure ?? (await runInR(webR, request));
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    return {
      type: 'failed',
      id: request.id,
      error: capError(`R couldn't run this cell: ${text}`),
      isFatal: false
    };
  }
}

/**
 * @sideEffect Installs the cell's packages, and posts what it installed.
 * @returns The cell's failure when a package can't run, or `undefined` once every one is installed.
 */
async function installPackages(webR: WebR, request: LaneRunRequest): Promise<LaneReply | undefined> {
  const {installed, error} = await installRPackages(webR, request.source, request.pins);
  lifetime.signal.throwIfAborted();
  if (Object.keys(installed).length > 0) {
    postLaneReply({type: 'packages', id: request.id, installed} satisfies LaneReply);
  }
  return error === undefined
    ? undefined
    : {type: 'failed', id: request.id, error: capError(error), isFatal: false};
}

/** @sideEffect Runs the cell in R, and posts its printing. */
async function runInR(webR: WebR, request: LaneRunRequest): Promise<LaneReply> {
  const shelter = await new webR.Shelter();
  lifetime.signal.throwIfAborted();
  try {
    // Each value crosses as R source, which R's parser builds, and the cell's code as a string R
    // parses itself, so nothing of either is ever read as this file's code.
    const env = await new shelter.REnvironment({
      code: request.source,
      namespace: request.modulePath,
      exports_code: writeRLiteral(listRExports(request.source)),
      inputs_code: writeRInputs(request.inputs),
      live_code: writeRLiteral(request.livePaths)
    });
    lifetime.signal.throwIfAborted();
    const {result, output} = await shelter.captureR(RUN_CALL, {
      env,
      withAutoprint: false,
      captureGraphics: false
    });
    lifetime.signal.throwIfAborted();
    postPrinted(request.cellName, request.generation, output);
    const value = await result.toJs();
    lifetime.signal.throwIfAborted();
    const outcome = readRunOutcome(value as RJsNode);
    if ('error' in outcome) {
      return {type: 'failed', id: request.id, error: capError(outcome.error), isFatal: false};
    }
    return {type: 'finished', id: request.id, ...outcome};
  } finally {
    if (!lifetime.signal.aborted) {
      await shelter.purge();
    }
  }
}

/**
 * A load that failed, as when the CDN was out of reach, is forgotten, so the next cell tries again.
 * @sideEffect Loads webR on first use, and R's helpers into it.
 */
function readWebR(): Promise<WebR> {
  loaded.r ??= loadWebR(reportCrash, lifetime.signal).then(
    async webR => {
      lifetime.signal.throwIfAborted();
      await webR.evalRVoid(RUN_CELL);
      lifetime.signal.throwIfAborted();
      return webR;
    },
    (error: unknown) => {
      loaded.r = undefined;
      throw error;
    }
  );
  return loaded.r;
}

/** @sideEffect Says R can't go on, which ends this Worker. */
function reportCrash(reason: string): void {
  if (lifetime.signal.aborted) {
    return;
  }
  const because = reason === '' ? '' : `: ${reason}`;
  postLaneReply({
    type: 'fatal',
    error: capError(
      `R stopped after an error it can't recover from${because}. It starts afresh for the next run.`
    )
  } satisfies LaneReply);
}

/**
 * Sends what a run printed as the cell's log, keeping only the newest lines the log keeps and counting
 * the rest.
 * @sideEffect Posts the cell's log.
 */
function postPrinted(cellName: string, generation: number, output: readonly RPrinted[]): void {
  if (lifetime.signal.aborted) {
    return;
  }
  const printed = readPrintedEntries(output);
  if (printed.length === 0) {
    return;
  }
  const entries = printed.slice(-MAX_LOG_ENTRIES).map(entry => ({...entry, text: truncateEntry(entry.text)}));
  const omitted = printed.length - entries.length;
  postLaneReply({type: 'log', cellName, generation, entries, omitted} satisfies LaneReply);
}

function capError(error: string): string {
  return error.slice(0, MAX_ERROR_LENGTH);
}
