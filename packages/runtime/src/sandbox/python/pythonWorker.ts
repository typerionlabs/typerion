/*
 * Runs Python cells in Pyodide, off the runtime's thread, so Python never holds up the page. Pyodide
 * loads on the first cell, and each cell's packages from Pyodide's own set load from its imports.
 */

import {truncateEntry} from '#/sandbox/logQueue.ts';
import {checkIsFatal, loadPyodide, readPackageFailures} from '#/sandbox/python/pyodide.ts';
import type {Pyodide} from '#/sandbox/python/pyodide.ts';
import type {PythonLogEntry, PythonReply, PythonRunRequest} from '#/sandbox/python/pythonLane.ts';
import RUN_CELL from '#/sandbox/python/runCell.py?raw';
import {MAX_ERROR_LENGTH, MAX_LOG_ENTRIES} from '#/schemas/messages.ts';

/*
 * Types.
 */

type PyProxy = {
  readonly toJs: (options: {
    readonly dict_converter: typeof Object.fromEntries;
    readonly create_proxies: false;
  }) => unknown;
  readonly destroy: () => void;
};

type RunCell = (
  cellName: string,
  modulePath: string,
  source: string,
  inputs: unknown,
  livePaths: unknown
) => Promise<PyProxy>;

type RunOutcome =
  | {readonly exports: Record<string, unknown>; readonly code: Record<string, string>}
  | {readonly error: string};

type Printed = {entries: PythonLogEntry[]; omitted: number};

/*
 * Constants.
 */

/** Often enough that a slow cell's printing shows as it goes, whenever its code awaits. */
const PRINT_FLUSH_MS = 50;

/*
 * Script.
 */

const loaded: {python: Promise<Pyodide> | undefined} = {python: undefined};

/** The cell running now, which an error no code caught is logged to. */
const running: {cellName: string | undefined} = {cellName: undefined};

/** What each cell printed that the runtime hasn't had, newest last, past those it left out. */
const printedByCell = new Map<string, Printed>();

const flush = {isQueued: false};

self.addEventListener('message', (event: MessageEvent<PythonRunRequest>) => {
  void runCell(event.data).then(reply => self.postMessage(reply satisfies PythonReply));
});
// An error a cell's callback or task threw after its code returned is the cell's to read, not the
// end of Python, unless Pyodide itself can't go on.
self.addEventListener('error', event => {
  event.preventDefault();
  reportUncaught(event.error ?? event.message);
});
self.addEventListener('unhandledrejection', event => {
  event.preventDefault();
  reportUncaught(event.reason);
});

/*
 * Helpers.
 */

/** @sideEffect Loads Pyodide and the cell's packages, runs the cell, and posts its printing. */
async function runCell(request: PythonRunRequest): Promise<PythonReply> {
  running.cellName = request.cellName;
  try {
    const python = await readPython();
    const packageFailure = await loadImportedPackages(python, request);
    if (packageFailure !== undefined) {
      return {type: 'failed', id: request.id, error: capError(packageFailure), isFatal: false};
    }
    const run = python.globals.get('run_cell') as RunCell;
    const result = await run(
      request.cellName,
      request.modulePath,
      request.source,
      python.toPy(request.inputs),
      python.toPy(request.livePaths)
    );
    const outcome = readOutcome(result);
    if ('error' in outcome) {
      return {type: 'failed', id: request.id, error: capError(outcome.error), isFatal: false};
    }
    return {type: 'finished', id: request.id, ...outcome};
  } catch (error) {
    return {
      type: 'failed',
      id: request.id,
      error: capError(describeFailure(error)),
      isFatal: checkIsFatal(error)
    };
  } finally {
    flushPrinted();
    running.cellName = undefined;
  }
}

/**
 * A load that failed, as when the CDN was out of reach, is forgotten, so the next cell tries again.
 * @sideEffect Loads Pyodide on first use, and sends what cells print to the runtime.
 */
function readPython(): Promise<Pyodide> {
  loaded.python ??= loadPyodide().then(
    python => {
      // Python's own printing goes to the cell whose code printed. Only what Pyodide writes itself
      // comes here, which belongs to the cell running.
      python.setStdout({batched: text => recordRunningPrinted('log', text)});
      python.setStderr({batched: text => recordRunningPrinted('error', text)});
      python.runPython(RUN_CELL);
      (python.globals.get('set_printer') as (printer: typeof recordPrinted) => void)(recordPrinted);
      return python;
    },
    (error: unknown) => {
      loaded.python = undefined;
      throw error;
    }
  );
  return loaded.python;
}

/**
 * The packages of Pyodide's own set that the cell imports. A cell Python can't parse loads nothing
 * here, and its run says why in the cell's words.
 * @sideEffect Loads the packages, and logs what Pyodide wrote of them to the cell.
 * @returns Why a package didn't load, in the cell's words, or `undefined` when every one did.
 */
async function loadImportedPackages(python: Pyodide, request: PythonRunRequest): Promise<string | undefined> {
  const written: string[] = [];
  await python
    .loadPackagesFromImports(request.source, {
      messageCallback: () => undefined,
      errorCallback: text => written.push(text)
    })
    .catch(rethrowUnlessSyntaxError);
  const {failures, others} = readPackageFailures(written);
  for (const line of others) {
    recordPrinted(request.cellName, 'error', line);
  }
  return failures.length === 0 ? undefined : failures.join('\n');
}

/** @sideEffect Frees the result's proxy. */
function readOutcome(result: PyProxy): RunOutcome {
  try {
    return result.toJs({dict_converter: Object.fromEntries, create_proxies: false}) as RunOutcome;
  } finally {
    result.destroy();
  }
}

/**
 * Only the newest lines the log keeps are held, and the rest are counted, so a loop that prints a
 * million lines holds a few hundred.
 * @sideEffect Writes `printedByCell`, and queues its flush.
 */
function recordPrinted(cellName: string, level: PythonLogEntry['level'], text: string): void {
  const printed = printedByCell.get(cellName) ?? {entries: [], omitted: 0};
  printedByCell.set(cellName, printed);
  printed.entries.push({level, text: truncateEntry(text)});
  if (printed.entries.length > MAX_LOG_ENTRIES * 2) {
    const dropped = printed.entries.length - MAX_LOG_ENTRIES;
    printed.entries.splice(0, dropped);
    printed.omitted += dropped;
  }
  if (!flush.isQueued) {
    flush.isQueued = true;
    setTimeout(flushPrinted, PRINT_FLUSH_MS);
  }
}

/** @sideEffect Records the line for the running cell, or drops it when none runs. */
function recordRunningPrinted(level: PythonLogEntry['level'], text: string): void {
  if (running.cellName !== undefined) {
    recordPrinted(running.cellName, level, text);
  }
}

/** @sideEffect Posts what each cell printed, and empties `printedByCell`. */
function flushPrinted(): void {
  flush.isQueued = false;
  for (const [cellName, printed] of printedByCell) {
    const entries = printed.entries.slice(-MAX_LOG_ENTRIES);
    const omitted = printed.omitted + printed.entries.length - entries.length;
    self.postMessage({type: 'log', cellName, entries, omitted} satisfies PythonReply);
  }
  printedByCell.clear();
}

/** @sideEffect Ends Python on a fatal error, or logs the error to the running cell. */
function reportUncaught(error: unknown): void {
  if (checkIsFatal(error)) {
    self.postMessage({type: 'fatal', error: capError(describeFailure(error))} satisfies PythonReply);
    return;
  }
  recordRunningPrinted('error', describeThrown(error));
}

/** @throws `error`, unless it's the cell's syntax error, which the cell's run reports itself. */
function rethrowUnlessSyntaxError(error: unknown): void {
  if ((error as {readonly type?: unknown} | undefined)?.type !== 'SyntaxError') {
    throw error;
  }
}

function describeFailure(error: unknown): string {
  if (checkIsFatal(error)) {
    return `Python stopped after an error it can't recover from: ${describeThrown(error)} It starts afresh for the next run.`;
  }
  return `Python couldn't run this cell: ${describeThrown(error)}`;
}

function describeThrown(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function capError(error: string): string {
  return error.slice(0, MAX_ERROR_LENGTH);
}
