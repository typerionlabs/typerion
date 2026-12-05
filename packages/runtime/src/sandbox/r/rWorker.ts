/*
 * Runs R cells in webR, off the runtime's thread, so R never holds up the page. webR loads on the
 * first cell, and runs R in a Worker of its own, which ends with this one.
 */

import {listRExports, SHARE_HINTS} from '@typerionlabs/format/cells';

import {createEngineLoading} from '#/sandbox/engineLoading.ts';
import {createLaneDataFiles, describeLaneFailure} from '#/sandbox/laneDataFiles.ts';
import {answerLaneRuns, postLaneReply} from '#/sandbox/laneWorker.ts';
import {truncateEntry} from '#/sandbox/logQueue.ts';
import {readRAnswer} from '#/sandbox/r/rAnswers.ts';
import {installRPackages, RPackageInstallError} from '#/sandbox/r/rInstall.ts';
import {readPrintedEntries, readRunOutcome} from '#/sandbox/r/rOutput.ts';
import type {RPrinted} from '#/sandbox/r/rOutput.ts';
import {computeSvgCanvasScript} from '#/sandbox/r/rSvgCanvas.ts';
import RUN_CELL from '#/sandbox/r/runCell.R?raw';
import {writeRFileControls, writeRInputs, writeRLiteral} from '#/sandbox/r/rValues.ts';
import type {RJsNode} from '#/sandbox/r/rValues.ts';
import {loadWebR} from '#/sandbox/r/webR.ts';
import type {WebR} from '#/sandbox/r/webR.ts';
import {createReaderFileKey, createReaderFileStager} from '#/sandbox/readerFiles.ts';
import type {ReaderFileSystem, ReaderFileWriter} from '#/sandbox/readerFiles.ts';
import {describeFailedRead} from '#/sandbox/urlReads.ts';
import type {
  LaneNotebookFiles,
  LanePackages,
  LaneReply,
  LaneRQuestion,
  LaneRunRequest
} from '#/sandbox/workerLane.ts';
import {receiveRuntimeFiles} from '#/sandbox/workerRuntimeFiles.ts';
import type {ControlSnapshot, NativeFileControl, NativeValueControl} from '#/schemas/controls.ts';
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
import type {MissingPackage, RAnswer, RQuestion, RunLoading} from '#/schemas/messages.ts';
import {CATEGORY_COLORS, SEQUENTIAL_COLORS} from '#/theme.ts';

/*
 * Types.
 */

type RControls = {
  readonly fileControls: readonly NativeFileControl[] | undefined;
  readonly valueControls: readonly NativeValueControl[] | undefined;
};

/*
 * Constants.
 */

const NO_CONTROLS: RControls = {fileControls: undefined, valueControls: undefined};

const RUN_CALL =
  '.typerion$run(code, namespace, exports_code, inputs_code, live_code, file_controls_code, file_scope, control_limit, label_limit, bridge_run, bridge_generation, table_picks_code, value_starts, folder)';

const OCTAL = 8;

/** How often, and how long, R's start waits for the chart font its charts measure their words in. */
const FONT_POLL_MS = 20;
const FONT_TIMEOUT_MS = 30_000;

/** Only this fixed bootstrap reaches JavaScript. Cell data stays in native R bindings. */
const TABLE_BOOTSTRAP = `(() => {
  if (globalThis.TyperionRTableBridge === undefined) {
    importScripts(${JSON.stringify(`${self.location.origin}/rTableBridge.js`)});
  }
  return globalThis.TyperionRTableBridge.dispatch();
})()`;

/*
 * Script.
 */

const loaded: {
  r: Promise<WebR> | undefined;
  files: ReturnType<typeof createReaderFileStager> | undefined;
  dataFiles: ReturnType<typeof createLaneDataFiles> | undefined;
} = {r: undefined, files: undefined, dataFiles: undefined};
const lifetime = new AbortController();

const runtimeFiles = receiveRuntimeFiles();
const engineLoading = createEngineLoading('R');

answerLaneRuns(runCell, dropCell, lifetime, undefined, askR);

/*
 * Helpers.
 */

/** @sideEffect Forgets a dropped namespace without loading an unused language. */
async function dropCell(request: {readonly modulePath: string; readonly generation: number}): Promise<void> {
  if (loaded.r === undefined) {
    return;
  }
  const webR = await loaded.r;
  lifetime.signal.throwIfAborted();
  await readFileStager(webR).drop(request.modulePath, request.generation);
  await webR.evalRVoid(`.typerion$drop(${writeRLiteral(request.modulePath)})`);
}

/** @sideEffect Loads webR and the cell's packages, runs the cell, and posts its printing and packages. */
async function runCell(request: LaneRunRequest<'r'>): Promise<LaneReply> {
  const reportLoading = (loading: RunLoading): void => {
    postLaneReply({type: 'loading', id: request.id, loading});
  };
  const stopFollowing = engineLoading.follow(reportLoading);
  try {
    const webR = await readWebR();
    lifetime.signal.throwIfAborted();
    const failure = await prepareRun(webR, request);
    if (failure !== undefined) {
      await readFileStager(webR).drop(request.modulePath);
      return failure;
    }
    await readFileStager(webR).stage(
      request.modulePath,
      request.generation,
      request.livePaths,
      request.fileReferences,
      request.fileControls
    );
    readFileStager(webR).bind(
      request.modulePath,
      request.generation,
      request.inputs,
      request.fileOccurrences
    );
    reportLoading({phase: 'executing'});
    return await runInR(webR, request);
  } catch (error) {
    const interpreter = readCleanupInterpreter();
    if (interpreter !== undefined) {
      await readFileStager(await interpreter).drop(request.modulePath);
    }
    return createRFailureReply(request.id, error, 'bridge');
  } finally {
    stopFollowing();
  }
}

/**
 * @sideEffect Installs the cell's packages, and posts what it installed.
 * @returns The cell's failure when a package can't run, or `undefined` once every one is installed.
 */
async function installPackages(webR: WebR, request: LaneRunRequest<'r'>): Promise<LaneReply | undefined> {
  const {
    installed,
    bytes,
    error,
    package: missingPackage
  } = await installRPackages(webR, request.source, request.pins, request.packageStore, loading => {
    postLaneReply({type: 'loading', id: request.id, loading});
  }).catch((error: unknown) => {
    // The packages placed before one failed stay in webR, so a later run never installs them again.
    if (error instanceof RPackageInstallError && !lifetime.signal.aborted) {
      postInstalled(request.id, error.installed, error.bytes);
    }
    throw error;
  });
  lifetime.signal.throwIfAborted();
  postInstalled(request.id, installed, bytes);
  return error === undefined
    ? undefined
    : createRFailureReply(request.id, error, 'cell', undefined, missingPackage);
}

/** @sideEffect Posts the packages a run installed, for the lock to pin, when it installed any. */
function postInstalled(id: number, installed: LanePackages, bytes: number): void {
  if (Object.keys(installed).length > 0) {
    postLaneReply({type: 'packages', id, installed, bytes} satisfies LaneReply);
  }
}

/** @sideEffect Runs the cell in R, and posts its printing. */
async function runInR(webR: WebR, request: LaneRunRequest<'r'>): Promise<LaneReply> {
  const shelter = await new webR.Shelter();
  lifetime.signal.throwIfAborted();
  try {
    // Each value crosses as R source, which R's parser builds, and the cell's code as a string R
    // parses itself, so nothing of either is ever read as this file's code.
    const env = await new shelter.REnvironment({
      code: request.source,
      namespace: request.modulePath,
      exports_code: writeRLiteral(listRExports(request.source)),
      inputs_code: writeRInputs(request.inputs, readFileStager(webR).read, request),
      live_code: writeRLiteral(request.livePaths),
      file_controls_code: writeRFileControls(request.fileControls, readFileStager(webR).read, request),
      file_scope: createReaderFileKey(),
      control_limit: String(MAX_CONTROLS),
      label_limit: String(MAX_CONTROL_LABEL_LENGTH),
      bridge_run: String(request.id),
      bridge_generation: String(request.generation),
      table_picks_code: writeTablePicks(request.tablePicks),
      value_starts: writeValueStarts(request.valueStarts),
      folder: request.notebookFiles.folder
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
    const outcome = readRunOutcome(value as RJsNode, {
      owner: request,
      inputOrigins: request.languageInput.inputOrigins,
      read: readFileStager(webR).read
    });
    if ('error' in outcome) {
      await readFileStager(webR).drop(request.modulePath);
      return {
        ...(await createRCellFailure(request.id, outcome, request.notebookFiles)),
        display: outcome.display,
        table: outcome.table
      };
    }
    if (outcome.fileControls === undefined) {
      throw new Error('R finished without reporting its native file declarations.');
    }
    await readFileStager(webR).settle(
      request.modulePath,
      request.generation,
      request.inputFileReferences,
      request.fileControls,
      outcome.fileControls
    );
    return {type: 'finished', id: request.id, ...outcome};
  } finally {
    if (!lifetime.signal.aborted) {
      await shelter.purge();
    }
  }
}

/**
 * @sideEffect Installs the cell's packages, and writes the run's files into R's file system.
 * @returns The reply a package's failure or a file's failed write gives, or `undefined` once ready.
 */
async function prepareRun(webR: WebR, request: LaneRunRequest<'r'>): Promise<LaneReply | undefined> {
  const packageFailure = await installPackages(webR, request);
  if (packageFailure !== undefined) {
    return packageFailure;
  }
  loaded.dataFiles ??= createLaneDataFiles(
    {
      ...createRFileSystem(webR),
      makeFolder: async path => {
        lifetime.signal.throwIfAborted();
        await webR.evalRVoid(`dir.create(${writeRLiteral(path)}, recursive = TRUE, showWarnings = FALSE)`);
      },
      setFolderMode: async (paths, mode) => {
        lifetime.signal.throwIfAborted();
        const folders = writeRLiteral(paths);
        const octal = writeRLiteral(mode.toString(OCTAL));
        await webR.evalRVoid(`stopifnot(all(Sys.chmod(Filter(dir.exists, ${folders}), mode = ${octal})))`);
      }
    },
    error => capError(`R couldn't run this cell: ${error instanceof Error ? error.message : String(error)}`),
    postLaneReply
  );
  return loaded.dataFiles.sync(request.id, request.notebookFiles);
}

/**
 * A load that failed, as when the CDN was out of reach, is forgotten, so the next cell tries again.
 * @sideEffect Loads webR on first use, and R's helpers into it.
 */
function readWebR(): Promise<WebR> {
  if (loaded.r === undefined) {
    engineLoading.download();
  }
  loaded.r ??= loadWebR(reportCrash, lifetime.signal, runtimeFiles.readPinnedFile, engineLoading.start).then(
    async webR => {
      lifetime.signal.throwIfAborted();
      await webR.evalRVoid(RUN_CELL);
      await webR.evalRVoid(
        `.typerion$share_hints <- ${writeRLiteral(SHARE_HINTS)}
.typerion$table_bootstrap <- ${writeRLiteral(TABLE_BOOTSTRAP)}`
      );
      await webR.evalRVoid(`.typerion$category_colors <- ${writeRColors(CATEGORY_COLORS)}`);
      await webR.evalRVoid(`.typerion$sequential_colors <- ${writeRColors(SEQUENTIAL_COLORS)}`);
      await webR.evalRVoid(
        `.typerion$configure_native_chart_caps(${MAX_CHART_MARKS}, ${MAX_MARK_LINES}, ${MAX_MARKS_TEXT_LENGTH}, ${MAX_TEXT_LENGTH}, ${MAX_CONTROL_LABEL_LENGTH}, ${MAX_PICK_BANDS}, ${FIGURE_CAPS['vega-lite'].length})`
      );
      await webR.evalRVoid(
        `invisible(webr::eval_js(${writeRLiteral(computeSvgCanvasScript(self.location.href))}))`
      );
      await waitForChartFont(webR);
      lifetime.signal.throwIfAborted();
      engineLoading.finish();
      return webR;
    },
    (error: unknown) => {
      loaded.r = undefined;
      engineLoading.finish();
      throw error;
    }
  );
  return loaded.r;
}

/**
 * R's answer about a cell's last run, or `undefined` before R has loaded or when R can't answer. A
 * question never loads R, and only names reach it, as the question's schema holds them.
 * @sideEffect Evaluates the question's names in R.
 */
async function askR(request: LaneRQuestion): Promise<RAnswer | undefined> {
  const webR = loaded.r === undefined ? undefined : await loaded.r.catch(() => undefined);
  if (webR === undefined) {
    return undefined;
  }
  const {question} = request;
  const shelter = await new webR.Shelter();
  try {
    const {result} = await shelter.captureR(`.typerion$${question.kind}(namespace, text, call)`, {
      env: await new shelter.REnvironment({namespace: request.namespace, ...readQuestionText(question)}),
      withAutoprint: false,
      captureGraphics: false
    });
    return readRAnswer(question.kind, (await result.toJs()) as RJsNode);
  } catch {
    return undefined;
  } finally {
    await shelter.purge();
  }
}

/**
 * The name or typed text R reads, and the call it's in. R reads an empty `call` as none, since webR
 * passes only strings into an environment.
 */
function readQuestionText(question: RQuestion): {readonly text: string; readonly call: string} {
  if (question.kind === 'complete') {
    return {text: question.token, call: question.call ?? ''};
  }
  return {text: question.name, call: ''};
}

/** Keeps snapshot arrays as R lists, including singleton arrays and optional match fields. */
function writeTablePicks(value: unknown): string {
  if (Array.isArray(value)) {
    return `list(${value.map(writeTablePicks).join(', ')})`;
  }
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value).filter(([, member]) => member !== undefined);
    const values = entries.map(([, member]) => writeTablePicks(member));
    return `stats::setNames(list(${values.join(', ')}), ${writeRLiteral(entries.map(([name]) => name))})`;
  }
  return writeRLiteral(value);
}

/**
 * The kept controls as JSON, which webR's Worker reads. A file's chosen files can't cross as JSON, and
 * the bridge reads a file only for its place among the labels, so it crosses with none chosen.
 */
function writeValueStarts(starts: readonly ControlSnapshot[] | undefined): string {
  return JSON.stringify(
    (starts ?? []).map(start =>
      start.kind === 'file' && typeof start.value === 'object' && 'key' in start.value
        ? {...start, value: {files: [], key: start.value.key, revision: start.value.revision}}
        : start
    )
  );
}

/** @sideEffect Creates the interpreter's file owner on its first staged request. */
function readFileStager(webR: WebR) {
  loaded.files ??= createReaderFileStager(createRFileSystem(webR));
  return loaded.files;
}

function createRFileSystem(webR: WebR): ReaderFileSystem {
  return {
    open: path => openRFile(webR, path),
    remove: async paths => {
      lifetime.signal.throwIfAborted();
      await webR.evalRVoid(
        `if (unlink(${writeRLiteral(paths)}) != 0L) stop("R could not release the chosen files.")`
      );
      lifetime.signal.throwIfAborted();
    },
    protect: async paths => {
      lifetime.signal.throwIfAborted();
      await webR.evalRVoid(
        `if (!all(Sys.chmod(${writeRLiteral(paths)}, mode = "0444"))) stop("R could not protect the chosen files.")`
      );
      lifetime.signal.throwIfAborted();
    }
  };
}

/** @sideEffect Creates an empty native file, then appends only the current bounded chunk. */
async function openRFile(webR: WebR, path: string): Promise<ReaderFileWriter> {
  lifetime.signal.throwIfAborted();
  await webR.FS.writeFile(path, new Uint8Array(), 'w');
  lifetime.signal.throwIfAborted();
  return {
    write: async bytes => {
      lifetime.signal.throwIfAborted();
      await webR.FS.writeFile(path, bytes, 'a');
      lifetime.signal.throwIfAborted();
    },
    close: () => lifetime.signal.throwIfAborted()
  };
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

/**
 * A cell's failure as R reported it, but for a read of a web address, which is worded as every
 * language words it, since webR's own words point at a console a reader can't see.
 * @sideEffect Requests the address once more when a read of it failed.
 */
async function createRCellFailure(
  id: number,
  outcome: Extract<ReturnType<typeof readRunOutcome>, {readonly error: string}>,
  files: LaneNotebookFiles
): Promise<Extract<LaneReply, {readonly type: 'failed'}>> {
  if (outcome.unread === undefined) {
    const error = describeLaneFailure(outcome.error, outcome.unopened, files);
    return createRFailureReply(id, error, 'cell', outcome, outcome.package);
  }
  const said = await describeFailedRead(outcome.unread);
  return createRFailureReply(id, `Error: ${said}`, 'cell', outcome, undefined);
}

function createRFailureReply(
  id: number,
  error: unknown,
  phase: 'bridge' | 'cell',
  controls: RControls = NO_CONTROLS,
  missingPackage?: MissingPackage
): Extract<LaneReply, {readonly type: 'failed'}> {
  const text = error instanceof Error ? error.message : String(error);
  return {
    type: 'failed',
    id,
    error: capError(phase === 'bridge' ? `R couldn't run this cell: ${text}` : text),
    isFatal: false,
    fileControls: controls.fileControls,
    valueControls: controls.valueControls,
    package: readRFailurePackage(error, missingPackage)
  };
}

function readRFailurePackage(error: unknown, missingPackage: MissingPackage | undefined) {
  if (missingPackage !== undefined) {
    return readMissingPackage(missingPackage);
  }
  return error instanceof RPackageInstallError ? readMissingPackage(error.package) : undefined;
}

function readCleanupInterpreter(): Promise<WebR> | undefined {
  return lifetime.signal.aborted ? undefined : loaded.r;
}

/** A palette as an R character vector. */
function writeRColors(colors: readonly string[]): string {
  return `c(${colors.map(color => writeRLiteral(color)).join(', ')})`;
}

/**
 * R measures a chart's words in the chart font, so nothing may draw before it has loaded.
 * @throws When the font failed to load, or didn't in time.
 */
async function waitForChartFont(webR: WebR): Promise<void> {
  const deadline = Date.now() + FONT_TIMEOUT_MS;
  for (;;) {
    const state = await readFontState(webR);
    if (state !== 'loading') {
      return checkFontLoaded(state);
    }
    if (Date.now() >= deadline) {
      throw new Error("The chart font didn't load in time for R's charts.");
    }
    await new Promise(resolve => setTimeout(resolve, FONT_POLL_MS));
  }
}

/** @throws With the reason the canvas gave, when the font failed to load. */
function checkFontLoaded(state: string): void {
  if (state !== 'ready') {
    throw new Error(state);
  }
}

function readFontState(webR: WebR): Promise<string> {
  return webR.evalRString('webr::eval_js("globalThis.typerionSvg.fontState()")');
}
