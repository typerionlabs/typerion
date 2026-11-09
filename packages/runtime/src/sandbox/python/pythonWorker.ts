/*
 * Runs Python cells in Pyodide, off the runtime's thread, so Python never holds up the page. Pyodide
 * loads on the first cell, and each cell's packages from Pyodide's own set load from its imports.
 */

import chartRegularFont from '@typerionlabs/ui/fonts/typerion-sans-latin-400.woff?url';
import chartSemiboldFont from '@typerionlabs/ui/fonts/typerion-sans-latin-600.woff?url';

import {describeOversizedFigure} from '#/sandbox/figures.ts';
import {answerLaneRuns, postLaneReply} from '#/sandbox/laneWorker.ts';
import {truncateEntry} from '#/sandbox/logQueue.ts';
import MATPLOTLIB_CHART from '#/sandbox/python/matplotlibChart.py?raw';
import {checkIsFatal, loadPyodide, readPackageFailures} from '#/sandbox/python/pyodide.ts';
import type {Pyodide} from '#/sandbox/python/pyodide.ts';
import {readPythonColumnSidecar} from '#/sandbox/python/pythonColumns.ts';
import RUN_CELL from '#/sandbox/python/runCell.py?raw';
import {prepareTableClone, restoreTableColumns} from '#/sandbox/tableColumns.ts';
import type {
  LaneChartRequest,
  LaneInput,
  LaneLogEntry,
  LaneReply,
  LaneRunRequest
} from '#/sandbox/workerLane.ts';
import {FIGURE_CAPS} from '#/schemas/displays.ts';
import type {ChartRedraw, FigureValue} from '#/schemas/displays.ts';
import {MAX_ERROR_LENGTH, MAX_LOG_ENTRIES} from '#/schemas/messages.ts';
import {CATEGORY_COLORS, CHART_FONT_FAMILY, CHART_FONT_STACK} from '#/theme.ts';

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

type PythonFunction<Args extends unknown[], Result> = ((...args: Args) => Result) & Pick<PyProxy, 'destroy'>;

type RunCell = ((
  cellName: string,
  modulePath: string,
  source: string,
  inputs: unknown,
  livePaths: unknown,
  generation: number,
  chartId: number
) => Promise<PyProxy>) &
  Pick<PyProxy, 'destroy'>;

type RunOutcome =
  | {
      readonly exports: Record<string, unknown>;
      readonly code: Record<string, string>;
      readonly display?: FigureValue;
    }
  | {readonly error: string};

type Printed = {readonly cellName: string; entries: LaneLogEntry[]; omitted: number};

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
const running: {cellName: string | undefined; generation: number | undefined} = {
  cellName: undefined,
  generation: undefined
};

/** What each cell printed that the runtime hasn't had, newest last, past those it left out. */
const printedByGeneration = new Map<number, Printed>();

const flush = {isQueued: false};

answerLaneRuns(runCell, dropCell, undefined, redrawChart);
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

/** @sideEffect Forgets the dropped cell's Python namespace without loading an unused language. */
async function dropCell(request: {
  readonly cellName: string;
  readonly modulePath: string;
  readonly generation: number;
}): Promise<void> {
  if (loaded.python === undefined) {
    return;
  }
  const python = await loaded.python;
  const drop = python.globals.get('drop_cell') as PythonFunction<[string, string, number], void>;
  try {
    drop(request.cellName, request.modulePath, request.generation);
    printedByGeneration.delete(request.generation);
  } finally {
    drop.destroy();
  }
}

/** @sideEffect Loads Pyodide and the cell's packages, runs the cell, and posts its printing. */
async function runCell(request: LaneRunRequest): Promise<LaneReply> {
  running.cellName = request.cellName;
  running.generation = request.generation;
  try {
    const python = await readPython();
    const packageFailure = await loadImportedPackages(python, request);
    if (packageFailure !== undefined) {
      forgetCell(python, request);
      return {type: 'failed', id: request.id, error: capError(packageFailure), isFatal: false};
    }
    const result = await runInPython(python, request);
    const outcome = readOutcome(result);
    if ('error' in outcome) {
      return {type: 'failed', id: request.id, error: capError(outcome.error), isFatal: false};
    }
    return {type: 'finished', id: request.id, ...outcome};
  } catch (error) {
    const isFatal = checkIsFatal(error);
    if (!isFatal && loaded.python !== undefined) {
      forgetCell(await loaded.python, request);
    }
    return {
      type: 'failed',
      id: request.id,
      error: capError(describeFailure(error)),
      isFatal
    };
  } finally {
    flushPrinted();
    running.cellName = undefined;
    running.generation = undefined;
  }
}

/** @sideEffect Redraws the current retained figure without evaluating the cell source. */
async function redrawChart(request: LaneChartRequest): Promise<LaneReply> {
  if (loaded.python === undefined) {
    return {type: 'chart-redrawn', id: request.id};
  }
  running.cellName = request.cellName;
  running.generation = request.generation;
  try {
    return redrawInPython(await loaded.python, request);
  } catch (error) {
    const text = capError(describeFailure(error));
    return checkIsFatal(error)
      ? {type: 'fatal', error: text}
      : {type: 'chart-redrawn', id: request.id, error: text};
  } finally {
    flushPrinted();
    running.cellName = undefined;
    running.generation = undefined;
  }
}

/** @sideEffect Draws the figure and releases its argument and function proxies. */
function redrawInPython(python: Pyodide, request: LaneChartRequest): LaneReply {
  const redraw = python.globals.get('redraw_chart') as PythonFunction<
    [string, number, number, unknown?],
    PyProxy | undefined | null
  >;
  try {
    const limits = request.limits === undefined ? undefined : (python.toPy(request.limits) as PyProxy);
    try {
      const result =
        limits === undefined
          ? redraw(request.cellName, request.generation, request.chartId)
          : redraw(request.cellName, request.generation, request.chartId, limits);
      return readRedrawReply(request.id, result);
    } finally {
      limits?.destroy();
    }
  } finally {
    redraw.destroy();
  }
}

/** @sideEffect Frees the redraw result's proxy. */
function readRedrawReply(id: number, result: PyProxy | undefined | null): LaneReply {
  if (result === undefined || result === null) {
    return {type: 'chart-redrawn', id};
  }
  try {
    const figure = result.toJs({dict_converter: Object.fromEntries, create_proxies: false}) as
      | ChartRedraw
      | {readonly error: string};
    if ('error' in figure) {
      return {type: 'chart-redrawn', id, error: capError(figure.error)};
    }
    checkFigureBounds(figure);
    return {type: 'chart-redrawn', id, redraw: figure};
  } finally {
    result.destroy();
  }
}

/** Releases Pyodide's argument proxies after Python has taken its own references. */
async function runInPython(python: Pyodide, request: LaneRunRequest): Promise<PyProxy> {
  const run = python.globals.get('run_cell') as RunCell;
  // Pyodide converts these known dict/list inputs into owned container proxies.
  const inputs = python.toPy(withTableColumns(request.inputs)) as PyProxy;
  const livePaths = python.toPy(request.livePaths) as PyProxy;
  try {
    return await run(
      request.cellName,
      request.modulePath,
      request.source,
      inputs,
      livePaths,
      request.generation,
      request.id
    );
  } finally {
    run.destroy();
    inputs.destroy();
    livePaths.destroy();
  }
}

/** Releases exports when failure happens before or after Python's own run boundary. */
function forgetCell(python: Pyodide, request: LaneRunRequest): void {
  const forget = python.globals.get('forget_cell') as PythonFunction<[string], void>;
  const retire = python.globals.get('retire_chart') as PythonFunction<[string, number], void>;
  try {
    forget(request.modulePath);
    retire(request.cellName, request.generation);
  } finally {
    forget.destroy();
    retire.destroy();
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
      python.runPython(MATPLOTLIB_CHART);
      python.runPython(RUN_CELL);
      (python.globals.get('set_printer') as (printer: typeof recordPrinted) => void)(recordPrinted);
      configureCharts(python);
      return python;
    },
    (error: unknown) => {
      loaded.python = undefined;
      throw error;
    }
  );
  return loaded.python;
}

/** @sideEffect Supplies the licensed fonts and shared chart palette to the interpreter. */
function configureCharts(python: Pyodide): void {
  const configure = python.globals.get('configure_chart_runtime') as PythonFunction<[unknown], void>;
  const config = python.toPy({
    fontFamily: CHART_FONT_FAMILY,
    fontStack: CHART_FONT_STACK,
    categoryColors: CATEGORY_COLORS,
    svgCap: FIGURE_CAPS.svg.length,
    fonts: [
      {url: new URL(chartRegularFont, self.location.origin).href, file: 'typerion-sans-400.ttf'},
      {url: new URL(chartSemiboldFont, self.location.origin).href, file: 'typerion-sans-600.ttf'}
    ]
  }) as PyProxy;
  try {
    configure(config);
  } finally {
    config.destroy();
    configure.destroy();
  }
}

/**
 * The packages of Pyodide's own set that the cell imports. A cell Python can't parse loads nothing
 * here, and its run says why in the cell's words.
 * @sideEffect Loads the packages, and logs what Pyodide wrote of them to the cell.
 * @returns Why a package didn't load, in the cell's words, or `undefined` when every one did.
 */
async function loadImportedPackages(python: Pyodide, request: LaneRunRequest): Promise<string | undefined> {
  const written: string[] = [];
  await python
    .loadPackagesFromImports(request.source, {
      messageCallback: () => undefined,
      errorCallback: text => written.push(text)
    })
    .catch(rethrowUnlessSyntaxError);
  const {failures, others} = readPackageFailures(written);
  for (const line of others) {
    recordPrinted(request.cellName, request.generation, 'error', line);
  }
  return failures.length === 0 ? undefined : failures.join('\n');
}

/** @throws When a Python figure exceeds its kind's caps. */
function checkFigureBounds(display: FigureValue | undefined): void {
  const oversized = describeOversizedFigure(display);
  if (oversized !== undefined) {
    throw new Error(oversized);
  }
}

/** @sideEffect Frees the result's proxy. */
function readOutcome(result: PyProxy): RunOutcome {
  try {
    const outcome = result.toJs({dict_converter: Object.fromEntries, create_proxies: false}) as RunOutcome;
    if ('exports' in outcome) {
      restoreTableColumns(prepareTableClone(outcome.exports));
      checkFigureBounds(outcome.display);
    }
    return outcome;
  } finally {
    result.destroy();
  }
}

function withTableColumns(inputs: Readonly<Record<string, LaneInput>>) {
  const roots = Object.fromEntries(Object.entries(inputs).map(([path, input]) => [path, input.values]));
  const columns = readPythonColumnSidecar(roots);
  return Object.fromEntries(
    Object.entries(inputs).map(([path, input]) => [path, {...input, columnTypes: columns?.get(path)}])
  );
}

/**
 * Only the newest lines the log keeps are held, and the rest are counted, so a loop that prints a
 * million lines holds a few hundred.
 * @sideEffect Writes `printedByGeneration`, and queues its flush.
 */
function recordPrinted(
  cellName: string,
  generation: number,
  level: LaneLogEntry['level'],
  text: string
): void {
  const printed = printedByGeneration.get(generation) ?? {cellName, entries: [], omitted: 0};
  printedByGeneration.set(generation, printed);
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
function recordRunningPrinted(level: LaneLogEntry['level'], text: string): void {
  if (running.cellName !== undefined && running.generation !== undefined) {
    recordPrinted(running.cellName, running.generation, level, text);
  }
}

/** @sideEffect Posts what each cell incarnation printed, and empties `printedByGeneration`. */
function flushPrinted(): void {
  flush.isQueued = false;
  for (const [generation, printed] of printedByGeneration) {
    const entries = printed.entries.slice(-MAX_LOG_ENTRIES);
    const omitted = printed.omitted + printed.entries.length - entries.length;
    postLaneReply({
      type: 'log',
      cellName: printed.cellName,
      generation,
      entries,
      omitted
    } satisfies LaneReply);
  }
  printedByGeneration.clear();
}

/** @sideEffect Ends Python on a fatal error, or logs the error to the running cell. */
function reportUncaught(error: unknown): void {
  if (checkIsFatal(error)) {
    postLaneReply({type: 'fatal', error: capError(describeFailure(error))} satisfies LaneReply);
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
