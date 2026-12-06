/*
 * Runs Python cells in Pyodide, off the runtime's thread, so Python never holds up the page. Pyodide
 * loads on preload or the first cell, and each cell's packages load from its imports.
 */

import {loadPyodide} from '@typerionlabs/python/pyodide';
import type {Pyodide} from '@typerionlabs/python/pyodide';
import chartRegularFont from '@typerionlabs/ui/fonts/typerion-sans-latin-400.woff?url';
import chartSemiboldFont from '@typerionlabs/ui/fonts/typerion-sans-latin-600.woff?url';

import {createEngineLoading} from '#/sandbox/engineLoading.ts';
import {computeChartDisplay, describeOversizedFigure, VEGA_LITE_SCHEMA} from '#/sandbox/figures.ts';
import {createLaneDataFiles, describeLaneFailure} from '#/sandbox/laneDataFiles.ts';
import {answerLaneRuns, postLaneReply} from '#/sandbox/laneWorker.ts';
import {truncateEntry} from '#/sandbox/logQueue.ts';
import {createNativeControls} from '#/sandbox/nativeControls.ts';
import type {NativeControls} from '#/sandbox/nativeControls.ts';
import {createNativeTableScope} from '#/sandbox/nativeTable.ts';
import {collectPickReferences, makeTransportPick} from '#/sandbox/pickTransport.ts';
import MATPLOTLIB_CHART from '#/sandbox/python/matplotlibChart.py?raw';
import {checkIsFatal} from '#/sandbox/python/pyodide.ts';
import {readPythonColumnSidecar} from '#/sandbox/python/pythonColumns.ts';
import {pythonDiagnostics} from '#/sandbox/python/pythonDiagnostics.ts';
import {
  checkHasBrokenPythonPackages,
  installPythonPackages,
  PythonModuleAdmissionError
} from '#/sandbox/python/pythonPackages.ts';
import PYTHON_TABLE from '#/sandbox/python/pythonTable.py?raw';
import RUN_CELL from '#/sandbox/python/runCell.py?raw';
import {createReaderFileKey, createReaderFileStager, readReaderFileKey} from '#/sandbox/readerFiles.ts';
import type {ReaderFileSystem, ReaderFileWriter} from '#/sandbox/readerFiles.ts';
import {requestVegaAxes} from '#/sandbox/requestVegaAxes.ts';
import {prepareTableClone, restoreTableColumns} from '#/sandbox/tableColumns.ts';
import {describeUnreadUrl, NETWORK_FAILURE_MESSAGES, URL_START_TIMEOUT_MS} from '#/sandbox/urlReads.ts';
import type {
  LaneChartRequest,
  LaneInput,
  LaneLogEntry,
  LaneReply,
  LaneRunRequest,
  LaneShareRequest,
  NativeTable
} from '#/sandbox/workerLane.ts';
import {receiveRuntimeFiles} from '#/sandbox/workerRuntimeFiles.ts';
import type {NativeFileControl, NativeValueControl} from '#/schemas/controls.ts';
import type {ChartRedraw, FigureValue} from '#/schemas/displays.ts';
import {
  FIGURE_CAPS,
  MAX_CHART_MARKS,
  MAX_CONTROLS,
  MAX_CONTROL_LABEL_LENGTH,
  MAX_MARK_LINES,
  MAX_MARKS_TEXT_LENGTH,
  MAX_PICK_BANDS,
  MAX_TEXT_LENGTH
} from '#/schemas/limits.ts';
import {MAX_ERROR_LENGTH, MAX_LOG_ENTRIES, readMissingPackage} from '#/schemas/messages.ts';
import type {MissingPackage, RunLoading} from '#/schemas/messages.ts';
import {CATEGORY_COLORS, CHART_FONT_FAMILY, CHART_FONT_STACK, SEQUENTIAL_COLORS} from '#/theme.ts';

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
  chartId: number,
  fileControls: unknown,
  fileScope: string,
  prepareTable: (rows: unknown) => unknown,
  controls: NativeControls,
  folder: string
) => Promise<PyProxy>) &
  Pick<PyProxy, 'destroy'>;

type RunOutcome = (
  | {
      readonly exports: Record<string, unknown>;
      readonly code: Record<string, string>;
      readonly deferred: Record<string, number>;
      readonly display?: FigureValue;
      readonly table?: NativeTable;
    }
  | {
      readonly error: string;
      readonly package?: MissingPackage;
      /** The path of a `FileNotFoundError` the cell's code didn't catch, as the code gave it. */
      readonly unopened?: string;
      readonly display?: FigureValue;
      readonly table?: NativeTable;
    }
) & {
  readonly fileControls: readonly NativeFileControl[] | undefined;
  readonly valueControls?: readonly NativeValueControl[];
};

type Printed = {readonly cellName: string; entries: LaneLogEntry[]; omitted: number};

/*
 * Constants.
 */

/** Often enough that a slow cell's printing shows as it goes, whenever its code awaits. */
const PRINT_FLUSH_MS = 50;

/*
 * Script.
 */

const loaded: {
  python: Promise<Pyodide> | undefined;
  files: ReturnType<typeof createReaderFileStager> | undefined;
  dataFiles: ReturnType<typeof createLaneDataFiles> | undefined;
} = {python: undefined, files: undefined, dataFiles: undefined};

/** The cell running now, which an error no code caught is logged to. */
const running: {cellName: string | undefined; generation: number | undefined} = {
  cellName: undefined,
  generation: undefined
};

/** What each cell printed that the runtime hasn't had, newest last, past those it left out. */
const printedByGeneration = new Map<number, Printed>();

const flush = {isQueued: false};

const runtimeFiles = receiveRuntimeFiles();
const engineLoading = createEngineLoading('Python');

answerLaneRuns(runCell, dropCell, undefined, redrawChart, undefined, readPython, shareValues);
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
  await readFileStager(python).drop(request.modulePath, request.generation);
  const drop = python.globals.get('drop_cell') as PythonFunction<[string, string, number], void>;
  try {
    drop(request.cellName, request.modulePath, request.generation);
    printedByGeneration.delete(request.generation);
  } finally {
    drop.destroy();
  }
}

/** @sideEffect Loads Pyodide and the cell's packages, runs the cell, and posts its printing. */
async function runCell(request: LaneRunRequest<'python'>): Promise<LaneReply> {
  const reportLoading = (loading: RunLoading): void => {
    postLaneReply({type: 'loading', id: request.id, loading});
  };
  const stopFollowing = engineLoading.follow(reportLoading);
  running.cellName = request.cellName;
  running.generation = request.generation;
  let fileControls: readonly NativeFileControl[] | undefined;
  let valueControls: readonly NativeValueControl[] | undefined;
  let python: Pyodide | undefined;
  try {
    python = await readPython();
    pythonDiagnostics?.mark('package admission started', request.cellName);
    await installPythonPackages(python, request.source, request.languageInput.packages, reportLoading);
    pythonDiagnostics?.mark('packages installed', request.cellName);
    const ended = await readDataFiles(python).sync(request.id, request.notebookFiles);
    if (ended !== undefined) {
      return ended;
    }
    await readFileStager(python).stage(
      request.modulePath,
      request.generation,
      request.livePaths,
      request.fileReferences,
      request.fileControls
    );
    readFileStager(python).bind(
      request.modulePath,
      request.generation,
      request.inputs,
      request.fileOccurrences
    );
    reportLoading({phase: 'executing'});
    const outcome = await runInPython(python, request);
    fileControls = outcome.fileControls;
    valueControls = outcome.valueControls;
    if ('error' in outcome) {
      await readFileStager(python).drop(request.modulePath);
      const reply: Extract<LaneReply, {type: 'failed'}> = {
        type: 'failed',
        id: request.id,
        error: capError(describeLaneFailure(outcome.error, outcome.unopened, request.notebookFiles)),
        isFatal: false,
        fileControls: outcome.fileControls,
        valueControls: outcome.valueControls,
        package: readMissingPackage(outcome.package),
        display: outcome.display,
        table: outcome.table
      };
      return reply;
    }
    if (outcome.fileControls === undefined) {
      throw new Error('Python finished without reporting its native file declarations.');
    }
    restoreTableColumns(prepareTableClone(outcome.exports));
    checkFigureBounds(outcome.display);
    await readFileStager(python).settle(
      request.modulePath,
      request.generation,
      request.inputFileReferences,
      request.fileControls,
      outcome.fileControls
    );
    return {type: 'finished', id: request.id, ...outcome};
  } catch (error) {
    const isFatal = checkEndsPython(error, python);
    if (!isFatal && python !== undefined) {
      forgetCell(python, request);
      await readFileStager(python).drop(request.modulePath);
    }
    const reply: Extract<LaneReply, {type: 'failed'}> = {
      type: 'failed',
      id: request.id,
      error: capError(describeFailure(error)),
      isFatal,
      fileControls,
      valueControls
    };
    if (error instanceof PythonModuleAdmissionError) {
      reply.package = readMissingPackage({ecosystem: 'python', name: error.moduleName});
    }
    return reply;
  } finally {
    stopFollowing();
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

/** @sideEffect Builds the JavaScript form of a finished cell's deferred exports in Python. */
async function shareValues(request: LaneShareRequest): Promise<LaneReply> {
  if (loaded.python === undefined) {
    return {
      type: 'values-shared',
      id: request.id,
      error: `${request.modulePath} ran in a Python that has since stopped, so it runs again before this cell.`
    };
  }
  const python = await loaded.python;
  const share = python.globals.get('share_values') as PythonFunction<[string, unknown], PyProxy>;
  const names = python.toPy(request.names) as PyProxy;
  try {
    const shared = readShared(share(request.modulePath, names));
    if ('error' in shared) {
      return {type: 'values-shared', id: request.id, error: capError(shared.error)};
    }
    restoreTableColumns(prepareTableClone(shared.exports));
    return {type: 'values-shared', id: request.id, exports: shared.exports, code: shared.code};
  } catch (error) {
    return {type: 'values-shared', id: request.id, error: capError(describeFailure(error))};
  } finally {
    share.destroy();
    names.destroy();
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

/** Releases Pyodide's proxies and the table scope when the body ends. */
async function runInPython(python: Pyodide, request: LaneRunRequest<'python'>): Promise<RunOutcome> {
  const run = python.globals.get('run_cell') as RunCell;
  const scope = createNativeTableScope(request.tablePicks);
  const controls = createNativeControls(request.valueStarts ?? [], (specJson, channels) =>
    requestVegaAxes(request.id, specJson, channels)
  );
  const arguments_: {inputs?: PyProxy; livePaths?: PyProxy; fileControls?: PyProxy} = {};
  try {
    // Pyodide converts these known dict/list inputs into owned container proxies.
    arguments_.inputs = python.toPy(withTableColumns(request.inputs)) as PyProxy;
    arguments_.livePaths = python.toPy(request.livePaths) as PyProxy;
    arguments_.fileControls = python.toPy(request.fileControls ?? []) as PyProxy;
    const outcome = readOutcome(
      await run(
        request.cellName,
        request.modulePath,
        request.source,
        arguments_.inputs,
        arguments_.livePaths,
        request.generation,
        request.id,
        arguments_.fileControls,
        createReaderFileKey(),
        scope.prepare,
        controls,
        request.notebookFiles.folder
      )
    );
    const chart = controls.readChart();
    const withControls = {...outcome, ...chart, valueControls: controls.calls()};
    if ('error' in withControls) {
      return withControls;
    }
    const table = scope.read();
    return table === undefined || chart !== undefined ? withControls : {...withControls, table};
  } finally {
    scope.end();
    run.destroy();
    arguments_.inputs?.destroy();
    arguments_.livePaths?.destroy();
    arguments_.fileControls?.destroy();
  }
}

/** @sideEffect Creates the interpreter's copy of the notebook's files on its first run. */
function readDataFiles(python: Pyodide) {
  loaded.dataFiles ??= createLaneDataFiles(
    {
      ...createPythonFileSystem(python),
      makeFolder: path => python.FS.mkdirTree(path),
      setFolderMode: (paths, mode) => {
        for (const path of paths.filter(folder => python.FS.analyzePath(folder).exists)) {
          python.FS.chmod(path, mode);
        }
      }
    },
    error => capError(describeFailure(error)),
    postLaneReply
  );
  return loaded.dataFiles;
}

/** Whether Pyodide failed past recovery, or a package left it broken, so its Worker must end. */
function checkEndsPython(error: unknown, python: Pyodide | undefined): boolean {
  return checkIsFatal(error) || (python !== undefined && checkHasBrokenPythonPackages(python));
}

/** Releases exports when failure happens before or after Python's own run boundary. */
function forgetCell(python: Pyodide, request: LaneRunRequest<'python'>): void {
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
  if (loaded.python === undefined) {
    engineLoading.download();
  }
  loaded.python ??= loadPyodide(fetch, runtimeFiles.readCheckedFile(), stage => {
    pythonDiagnostics?.mark(stage);
    engineLoading.start();
  }).then(
    python => {
      pythonDiagnostics?.mark('Pyodide started');
      pythonDiagnostics?.observeInterpreter(python);
      // Python's own printing goes to the cell whose code printed. Only what Pyodide writes itself
      // comes here, which belongs to the cell running.
      python.setStdout({batched: text => recordRunningPrinted('log', text)});
      python.setStderr({batched: text => recordRunningPrinted('error', text)});
      python.runPython(MATPLOTLIB_CHART);
      python.runPython(RUN_CELL);
      python.runPython(PYTHON_TABLE);
      const setPrinter = python.globals.get('set_printer') as PythonFunction<[typeof recordPrinted], void>;
      try {
        setPrinter(recordPrinted);
      } finally {
        setPrinter.destroy();
      }
      configureReaderFiles(python);
      configureCharts(python);
      configureUrlReads(python);
      engineLoading.finish();
      return python;
    },
    (error: unknown) => {
      loaded.python = undefined;
      engineLoading.finish();
      throw error;
    }
  );
  return loaded.python;
}

/** @sideEffect Supplies the licensed fonts and shared chart palette to the interpreter. */
function configureCharts(python: Pyodide): void {
  const configure = python.globals.get('configure_chart_runtime') as PythonFunction<
    [unknown, (json: string) => string],
    void
  >;
  const config = python.toPy({
    vegaLiteSchema: VEGA_LITE_SCHEMA,
    fontFamily: CHART_FONT_FAMILY,
    fontStack: CHART_FONT_STACK,
    categoryColors: CATEGORY_COLORS,
    sequentialColors: SEQUENTIAL_COLORS,
    svgCap: FIGURE_CAPS.svg.length,
    markCountCap: MAX_CHART_MARKS,
    markLinesCap: MAX_MARK_LINES,
    marksTextCap: MAX_MARKS_TEXT_LENGTH,
    textCap: MAX_TEXT_LENGTH,
    controlLabelCap: MAX_CONTROL_LABEL_LENGTH,
    pickBandCountCap: MAX_PICK_BANDS,
    pickMetadataCap: FIGURE_CAPS['vega-lite'].length,
    fonts: [
      {url: new URL(chartRegularFont, self.location.origin).href, file: 'typerion-sans-400.ttf'},
      {url: new URL(chartSemiboldFont, self.location.origin).href, file: 'typerion-sans-600.ttf'}
    ]
  }) as PyProxy;
  try {
    configure(config, (json: string) => computeChartDisplay(JSON.parse(json)).specJson);
  } finally {
    config.destroy();
    configure.destroy();
  }
}

/** @sideEffect Words a URL read no response came back from as every language does, and bounds its wait. */
function configureUrlReads(python: Pyodide): void {
  const configure = python.globals.get('configure_url_reads') as PythonFunction<
    [typeof describeUnreadUrl, number, readonly string[]],
    void
  >;
  try {
    configure(describeUnreadUrl, URL_START_TIMEOUT_MS, NETWORK_FAILURE_MESSAGES);
  } finally {
    configure.destroy();
  }
}

/** @sideEffect Installs the genuine-file resolver used by native `os.PathLike` values. */
function configureReaderFiles(python: Pyodide): void {
  const configure = python.globals.get('configure_reader_files') as PythonFunction<
    [unknown, unknown, unknown, unknown],
    void
  >;
  const limits = python.toPy({controls: MAX_CONTROLS, label: MAX_CONTROL_LABEL_LENGTH}) as PyProxy;
  try {
    configure(readFileStager(python).read, readReaderFileKey, limits, makeTransportPick);
  } finally {
    limits.destroy();
    configure.destroy();
  }
}

/** @sideEffect Creates the interpreter's file owner on its first staged request. */
function readFileStager(python: Pyodide) {
  loaded.files ??= createReaderFileStager(createPythonFileSystem(python));
  return loaded.files;
}

function createPythonFileSystem(python: Pyodide): ReaderFileSystem {
  return {
    open: path => openPythonFile(python, path),
    remove: paths => {
      for (const path of paths) {
        if (python.FS.analyzePath(path).exists) {
          python.FS.unlink(path);
        }
      }
    },
    protect: paths => {
      for (const path of paths) {
        python.FS.chmod(path, 0o444);
      }
    }
  };
}

/** @sideEffect Opens one native file and releases its stream when its chunks finish. */
function openPythonFile(python: Pyodide, path: string): ReaderFileWriter {
  const stream = python.FS.open(path, 'w');
  return {
    write: (bytes, position) => {
      if (python.FS.write(stream, bytes, 0, bytes.byteLength, position) !== bytes.byteLength) {
        throw new Error('Python could not stage every byte of this reader file.');
      }
    },
    close: () => python.FS.close(stream)
  };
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
    return outcome;
  } finally {
    result.destroy();
  }
}

function readShared(
  result: PyProxy
):
  | {readonly exports: Record<string, unknown>; readonly code: Record<string, string>}
  | {readonly error: string} {
  try {
    return result.toJs({dict_converter: Object.fromEntries, create_proxies: false}) as ReturnType<
      typeof readShared
    >;
  } finally {
    result.destroy();
  }
}

function withTableColumns(inputs: Readonly<Record<string, LaneInput>>) {
  const roots = Object.fromEntries(Object.entries(inputs).map(([path, input]) => [path, input.values]));
  const columns = readPythonColumnSidecar(roots);
  return Object.fromEntries(
    Object.entries(inputs).map(([path, input]) => [
      path,
      {...input, columnTypes: columns?.get(path), pickReferences: collectPickReferences(input.values)}
    ])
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
