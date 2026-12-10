/*
 * Runs in a frame on the sandbox origin, so notebook code can never reach the app's document, storage
 * or cookies.
 */

import {
  computeNativeNotebookPath,
  describeMissingNameImport,
  findMissingNameImport,
  readMissingName,
  listNativeImports,
  listLuaCellImports,
  listLuaNotebookImports,
  loadLuaParser,
  listPythonCellImports,
  listRCellImports,
  listTypeScriptImports
} from '@typerionlabs/format/cells';
import type {TypeScriptImport} from '@typerionlabs/format/cells';
import {CELL_LANGUAGE_BY_RUNTIME} from '@typerionlabs/format/file-languages';
import {isQueryCell, LANGUAGES, LANGUAGE_NAMES, type RuntimeLanguage} from '@typerionlabs/format/languages';
import {describePackageFailure} from '@typerionlabs/format/package-failure';
import * as v from 'valibot';

import {checkOwnsViewFrame, readFrameTheme, readRuntimeFileSource} from '#/frames.ts';
import {prepareCapturedGraph, retainCapturedGraph} from '#/lib/capturedGraph.ts';
import type {CapturedGraph, CapturedModuleContext} from '#/lib/capturedGraph.ts';
import {moveMember, moveRecord} from '#/lib/cellRecords.ts';
import {checkPickMetadataBudget} from '#/lib/chartPickAdmission.ts';
import {computeRecordedTableJson} from '#/lib/recordedTable.ts';
import {queryTableData} from '#/lib/tableQuery.ts';
import {BUILT_IN_EXPORTS, createBuiltInModules} from '#/sandbox/builtInModules.ts';
import {createCapturedModules} from '#/sandbox/capturedModules.ts';
import type {CapturedModules} from '#/sandbox/capturedModules.ts';
import {createCellFace} from '#/sandbox/cellFace.ts';
import {
  computeBodyPreludeSource,
  computeCellModuleSource,
  computeModulePreludeSource,
  computeSharedValuesModuleSource,
  planRerun,
  planExecution,
  listCellImports,
  listCellPackages,
  RUNTIME_BRIDGE_KEY
} from '#/sandbox/cellModules.ts';
import type {ExecutionCell, ExecutionSelection, PreludeBinding, RerunCause} from '#/sandbox/cellModules.ts';
import {createChartIdentities, writeChartText} from '#/sandbox/chartIdentities.ts';
import type {ChartIdentityLife} from '#/sandbox/chartIdentities.ts';
import {createChartPick, readChartPickOptions} from '#/sandbox/chartSelection.ts';
import type {ChartPickOptions} from '#/sandbox/chartSelection.ts';
import type {ControlPlacer} from '#/sandbox/controls.ts';
import {createControlSession, createImportedPlacer} from '#/sandbox/controlSession.ts';
import type {ControlSession} from '#/sandbox/controlSession.ts';
import {createDataFiles} from '#/sandbox/dataFiles.ts';
import type {DataFileReader, DataFileScope} from '#/sandbox/dataFiles.ts';
import {readPackageLoadFailure} from '#/sandbox/display/loadFailure.ts';
import {describeOversizedFigure} from '#/sandbox/figures.ts';
import {formatError, formatLogArgument, formatPreview} from '#/sandbox/formatValue.ts';
import {checkIsExpandable, inspectLevel, UNREADABLE_PREVIEW} from '#/sandbox/inspectValue.ts';
import {createLogQueue} from '#/sandbox/logQueue.ts';
import {installLoopCheck} from '#/sandbox/loopCheck.ts';
import {createLuaLane} from '#/sandbox/lua/luaLane.ts';
import {checkLuaValueProjection} from '#/sandbox/lua/luaValueAdmission.ts';
import {
  checkIsModuleLoadFailure,
  importModule,
  readModuleLoadFailure,
  readNpmPackagePin
} from '#/sandbox/moduleLoad.ts';
import {freezeCellExports, freezeOwnedData} from '#/sandbox/ownedData.ts';
import {createPackageGlobals} from '#/sandbox/packageGlobals.ts';
import {createStyleMirror} from '#/sandbox/packageStyles.ts';
import {fetchPinnedFile} from '#/sandbox/pinnedFiles.ts';
import {computePythonModulePath, describeOutOfMemory} from '#/sandbox/python/pythonCells.ts';
import {pythonDiagnostics} from '#/sandbox/python/pythonDiagnostics.ts';
import {
  computePythonPackageKey,
  computePythonReaders,
  createPythonLane
} from '#/sandbox/python/pythonLane.ts';
import {computeRNamespace, describeROutOfMemory} from '#/sandbox/r/rCells.ts';
import {createRLane} from '#/sandbox/r/rLane.ts';
import {createRPackageChecker, readPackageIndexInWorker} from '#/sandbox/r/rPackageIndex.ts';
import {computeReactModuleSource, REACT_MODULE_SPECIFIER} from '#/sandbox/reactModule.ts';
import {prepareReaderFileInputs} from '#/sandbox/readerFiles.ts';
import {createRunScheduler} from '#/sandbox/runScheduler.ts';
import type {StepOutcome} from '#/sandbox/runScheduler.ts';
import {createRuntimeFilesOpener} from '#/sandbox/runtimeFilesOpener.ts';
import type {RuntimeFilesOpener} from '#/sandbox/runtimeFilesOpener.ts';
import {
  beginTracking,
  checkIsSignal,
  effect,
  setEffectErrorHandler,
  signal,
  untrack
} from '#/sandbox/signals.ts';
import type {Signal, StateSignal} from '#/sandbox/signals.ts';
import {checkSqlSource, disposeSqlRuntime, warmSqlRuntime} from '#/sandbox/sql/sqlModule.ts';
import {readTableColumns} from '#/sandbox/tableColumns.ts';
import {computeTableData, computeTableDisplay, readExportColumnNames} from '#/sandbox/tables.ts';
import {createTableSelections, type DroppedPicks} from '#/sandbox/tableSelection.ts';
import type {TablePicks} from '#/sandbox/tableSelection.ts';
import type {TextModuleParts} from '#/sandbox/textModule.ts';
import {attachViewGestures} from '#/sandbox/viewGestures.ts';
import type {ViewModuleParts} from '#/sandbox/viewModule.ts';
import {applyViewTheme, mountView} from '#/sandbox/views.ts';
import type {MountedView} from '#/sandbox/views.ts';
import {readLaneInputs} from '#/sandbox/workerLane.ts';
import type {
  ChartLane,
  PreloadLane,
  LaneEvents,
  LaneInput,
  LaneLanguage,
  LaneNotebookFiles,
  LanePackages,
  LaneReader,
  LaneResult,
  LaneRunRequest,
  RLane,
  NativeTable,
  SharedExports
} from '#/sandbox/workerLane.ts';
import {readParentOrigin} from '#/sandboxConfig.ts';
import type {RunDependencies} from '#/schemas/capturedGraph.ts';
import type {ChartPickPart, ChartPoint, DisplayPick} from '#/schemas/chartPicks.ts';
import {checkIsDrawableControl, findUnheldControl} from '#/schemas/controls.ts';
import type {
  ControlDescriptor,
  ControlSnapshot,
  ControlValue,
  NativeFileControl,
  NativeValueControl
} from '#/schemas/controls.ts';
import type {ChartRedraw, DisplayValue, FigureValue} from '#/schemas/displays.ts';
import {MAX_TEXT_LENGTH} from '#/schemas/limits.ts';
import {
  hostMessageSchema,
  EXPORT_PREVIEW_MS,
  LOG_LEVELS,
  MAX_ERROR_LENGTH,
  MAX_EXPORTS,
  MAX_LEAKED_GLOBALS,
  RUNTIME_CHANNEL,
  runtimeMessageSchema
} from '#/schemas/messages.ts';
import type {
  FrameTheme,
  HostMessage,
  SqlCheckAnswer,
  LaneCell,
  LogLevel,
  PackageEcosystem,
  PackagePin,
  RunCell,
  RuntimeMessage
} from '#/schemas/messages.ts';
import type {InspectedLevel} from '#/schemas/outputValues.ts';
import type {PackageStores} from '#/schemas/packageStores.ts';
import type {TableData, TablePage, TableQuery, TableSelection} from '#/schemas/tables.ts';

/*
 * Types.
 */

type CellStep = RunCell & {readonly cellImports: readonly string[] | undefined} & (
    | {readonly captured?: undefined}
    | {
        readonly captured: CapturedExecution;
        readonly context: CapturedModuleContext;
      }
  );

type ExportPreview = Extract<RuntimeMessage, {readonly type: 'cell-finished'}>['exports'][number];

type ExecutableStep = Exclude<CellStep, {readonly kind: 'held'}>;
type TypeScriptStep = Exclude<ExecutableStep, LaneCell>;

type ImportedCellModule = {
  readonly namespace: Readonly<Record<string, unknown>>;
  readonly moduleUrl: string;
};

type CapturedExecution = {
  readonly key: string;
  graph: CapturedGraph;
  readonly modules: CapturedModules;
  readonly importsByModule: ReadonlyMap<string, readonly TypeScriptImport[]>;
  readonly roots: Set<string>;
  readonly lifetime: {
    active: number;
    isCurrent: boolean;
    graph: CapturedGraph;
  };
};

type PreparedNotebookRun = {
  readonly captured: CapturedExecution | undefined;
  readonly names: ReadonlySet<string>;
  readonly steps: readonly CellStep[];
  readonly executed: ReadonlySet<string> | undefined;
};

type ExecutionAuthority = {
  readonly runId: number;
  readonly steps: readonly CellStep[];
  readonly readerControlCells: ReadonlySet<string>;
  readonly rootNames: ReadonlySet<string>;
  readonly generations: ReadonlyMap<string, number>;
  readonly files: DataFileScope;
  readonly moduleUrlByPackage: ReadonlyMap<string, string>;
  readonly packageStores: PackageStores | undefined;
  readonly captured: CapturedExecution | undefined;
  readonly graph: CapturedGraph | undefined;
  readonly pythonKey: string | undefined;
  readonly pythonReaders: ReadonlySet<string>;
  liveNames: ReadonlySet<string>;
  readyNames: ReadonlySet<string>;
};

type ExecutionBatch = {
  readonly execution: ExecutionAuthority;
  readonly mode: 'source' | 'start' | 'remount' | 'reactive' | 'recovery';
};

type PendingRun = {
  readonly runId: number;
  cells: readonly RunCell[];
  cellGenerations: readonly CellGeneration[];
  heldCells: readonly string[];
  execute: readonly string[] | undefined;
  dependencies: RunDependencies | undefined;
  readonly moduleUrlByPackage: Readonly<Record<string, string>>;
  readonly packageStores: PackageStores | undefined;
  readonly files: Readonly<Record<string, string>>;
  preloads?: Set<PreloadLanguage>;
  /** The renames received before this run, by the runtime's name for each cell, which it commits. */
  readonly renames: ReadonlyMap<string, string>;
};

type LaneStep = Extract<CellStep, LaneCell>;

type LaneByLanguage = {readonly python: ChartLane; readonly r: RLane; readonly lua: PreloadLane};

/** A language whose row lets the host start its engine before a run needs it. */
type PreloadLanguage = {
  readonly [Language in LaneLanguage]: (typeof LANE_LANGUAGES)[Language]['preload'] extends undefined
    ? never
    : Language;
}[LaneLanguage];

type LaneImports = readonly {readonly cellName: string; readonly path: string}[];

type FinishedLaneResult = Extract<LaneResult, {readonly kind: 'finished'}> & {
  readonly fileControls: readonly NativeFileControl[];
};

type CellLanguage = RuntimeLanguage;

/**
 * A finished lane cell's exports whose JavaScript form waits for a cell in another language to import
 * them. `values` and `code` are the cell's own `SharedExports` records, which sharing fills in.
 */
type DeferredExports = {
  cellName: string;
  readonly language: LaneLanguage;
  readonly order: readonly string[];
  readonly previews: Readonly<Record<string, unknown>>;
  readonly values: Record<string, unknown>;
  readonly code: Record<string, string>;
  /** The deferred names not yet shared. */
  readonly pending: Set<string>;
  /** Each share waits for the one before, so a name is built once. */
  tail: Promise<void>;
};

type RShareReport = NonNullable<Extract<RuntimeMessage, {readonly type: 'cell-finished'}>['rShares']>;

/** What the runtime reads of each language that runs in a Worker of its own. */
type LaneLanguageInfo<Language extends LaneLanguage> = {
  /** The language as its messages name it. */
  readonly name: LaneReader['name'];
  readonly checkInputs: LaneReader['checkInputs'];
  /** Loads the parser the language's cells are read with before a run, once a cell needs it. */
  readonly loadSyntax: (() => Promise<unknown>) | undefined;
  /**
   * When the host may start the engine before a run needs it: `speculative` before any of the
   * language's cells is known, `admitted` once the latest manifest holds one.
   */
  readonly preload: 'speculative' | 'admitted' | undefined;
  readonly start: (events: LaneEvents) => LaneByLanguage[Language];
  /** The module path other cells of the language import a cell as. */
  readonly computeModulePath: (cellName: string) => string;
  readonly computeNotebookPath: (specifier: string, source: string) => string | Promise<string>;
  readonly listCellImports: (source: string) => readonly string[] | Promise<readonly string[]>;
  /** The cell's error, led by what to do when the language ran out of memory. */
  readonly describeOutOfMemory: (error: string) => string;
  readonly readLanguageInput: (
    step: Extract<LaneStep, {readonly language: Language}>,
    imported: LaneImports,
    inputs: Readonly<Record<string, LaneInput>>,
    execution: ExecutionAuthority
  ) => LaneRunRequest<Language>['languageInput'];
  readonly readPins:
    | ((step: Extract<LaneStep, {readonly language: Language}>) => Readonly<Record<string, PackagePin>>)
    | undefined;
  readonly readPackageStore: ((execution: ExecutionAuthority) => string | undefined) | undefined;
  readonly canQueryNativeCharts: true | undefined;
  readonly packageTransition:
    | {
        readonly readExecutionKey: (execution: ExecutionAuthority) => string | undefined;
        readonly readCurrentKey: () => string | undefined;
        readonly readReaders: (execution: ExecutionAuthority) => ReadonlySet<string>;
        readonly replace: (key: string | undefined) => void;
      }
    | undefined;
  readonly readShareReport:
    | ((step: LaneStep, shares: FinishedLaneResult['rShares']) => RShareReport | undefined)
    | undefined;
};

type LaneState<Language extends LaneLanguage> = {
  readonly lane: LaneByLanguage[Language];
  readonly cellsInWorker: Set<string>;
};

type LaneStates = {readonly [Language in LaneLanguage]: LaneState<Language>};

type ViewMount =
  | {readonly kind: 'mounted'; readonly view: MountedView | undefined}
  | {readonly kind: 'failed'; readonly error: unknown};

type RuntimeMessageBody = RuntimeMessage extends infer Message
  ? Message extends RuntimeMessage
    ? Omit<Message, 'channel'>
    : never
  : never;

type AsyncCellMessageBody = Exclude<
  Extract<RuntimeMessageBody, {readonly name: string}>,
  {readonly runId: number}
>;

type CellGeneration = Extract<HostMessage, {readonly type: 'run'}>['cellGenerations'][number];

type ChartQuery = Extract<HostMessage, {readonly type: 'redraw-chart'}>;

type ChartPickControl = Extract<ControlDescriptor, {kind: 'chartPick'}>;
type ChartPointProjection = NonNullable<TableQuery['pointProjection']>;

type Invalidation = Parameters<Parameters<typeof beginTracking>[0]>[0];

type CellRun = {
  readonly key: number;
  readonly generation: number;
  /** The run's authority, which a rename moves to the run that commits it. */
  execution: ExecutionAuthority;
  readonly language: CellLanguage;
  readonly beginBody: () => void;
  readonly readHasBodyBegun: () => boolean;
  readonly readHasBodyEnded: () => boolean;
  readonly bodyBegun: Promise<void>;
  readonly abandon: () => void;
  readonly readIsAbandoned: () => boolean;
  readonly readModule: (specifier: string) => Readonly<Record<string, unknown>>;
  readonly endBody: () => void;
  readonly prepareDisplay: () => Promise<void>;
  readonly stopEffects: () => void;
  readonly throwIfFailed: () => void;
  readonly readHasFinished: () => boolean;
  readonly markFinished: () => void;
  readonly dispose: () => void;
  readonly controls: ControlSession;
  readonly disposed: Promise<void>;
  readonly readDisplay: () => DisplayValue | undefined;
  /** The global names a TypeScript body made, which the author is told to share with `export`. */
  readonly readLeakedGlobals: () => readonly string[];
  nativeDisplay: FigureValue | undefined;
  nativeTable: {readonly data: TableData; readonly dispose: (() => void) | undefined} | undefined;
  nativeTablePicks: TablePicks | undefined;
  readonly readTable: () => TableData | undefined;
  readonly watchControls: (onChange: (controlId: number, value: ControlValue) => void) => void;
  readonly followNativeValues: (onChange: () => void) => void;
  nativeFileStarts: readonly ControlSnapshot[];
  /** The run's own effects and teardowns, which end as it does. */
  readonly scope: {readonly effect: typeof effect; readonly addDisposer: (dispose: () => void) => void};
};

type RunScope = CellRun['scope'] & {readonly stopEffects: () => void};

/** Whose cell a step is: the notebook's own, or one of a notebook it imports. */
type FileOwner = 'notebook' | 'imported';

/*
 * Constants.
 */

/** How a library names the globals it keeps for itself, which never count as a cell's leak. */
const LIBRARY_GLOBAL_PREFIX = '__';

/**
 * How many times in a row a cell may start its own next run, by setting a signal its body read, before
 * it's stopped as a loop. A body that settles does so in a run or two.
 */
const MAX_SELF_RERUNS = 100;

/** What the page shows when the runtime can't read its host, which a schema's own words never reach. */
const RUN_REJECTED = "This run couldn't start. Try again. If it still won't start, reload the page.";

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const NO_R_INPUT_ORIGINS: readonly string[] = [];
const NO_PACKAGE_PINS: Readonly<Record<string, PackagePin>> = {};

/**
 * A Python or R cell of the root notebook runs in this folder, which holds the notebook's files under
 * their lock paths, so `open('data/stars.csv')` reads one.
 */
const NOTEBOOK_FOLDER = '/notebook';

/**
 * An imported notebook's Python and R cells each run in a folder of their own below this one, named
 * for its address, as `/notebooks/typerion/milo/stars`. The working directory is the whole language's,
 * so in the root's folder they would read the root's files.
 */
const IMPORTED_NOTEBOOKS_FOLDER = '/notebooks';

const SPECIFIER_SCHEME_END = ':';

const NO_HELD_CELLS: ReadonlySet<string> = new Set();
const NO_CELL_NAMES: readonly string[] = [];
const NO_CELL_STEPS: readonly CellStep[] = [];

/** How a cell names another cell of its own notebook. */
const CELL_IMPORT_PREFIX = 'cell:';

/** An imported notebook's cell, named by its notebook's address and snapshot, never by its own name. */
const OWNED_CELL_PREFIX = 'typerion:_/';
const BUILT_IN_MODULES = Object.entries(BUILT_IN_EXPORTS);

/**
 * What a cell's module reads from its prelude, most first. Only the engine's parser knows every way a
 * cell can declare a top-level name, so each set that fails to link drops a name the cell may declare.
 */
const PRELUDE_BINDINGS: readonly (readonly PreludeBinding[])[] = [['console'], []];

const FILE_PRELUDE_BINDINGS: readonly (readonly PreludeBinding[])[] = [
  ['console', 'fetch'],
  ['console'],
  ['fetch'],
  []
];

/** Bound now, so a cell that replaces its `console` methods can't intercept the runtime's own logs. */
const NATIVE_CONSOLE = Object.fromEntries(
  LOG_LEVELS.map(level => [level, console[level].bind(console)])
) as Readonly<Record<LogLevel, (...values: unknown[]) => void>>;

const HOST_MESSAGE_HANDLERS: {
  readonly [Type in HostMessage['type']]: (message: Extract<HostMessage, {readonly type: Type}>) => void;
} = {
  ping: () => postToHost({type: 'pong'}),
  run: message => queueNotebook(message),
  'preload-engine': message => preloadEngine(message.runId, message.language),
  'start-cells': message => queueCellStart(message),
  'remount-views': message => queueViewRemount(message),
  tick: message => tickVisibleClocks(message.deltaMs),
  'set-visible': message => setVisible(message.cellName, message.isVisible),
  'set-theme': message => setTheme(message.theme),
  'set-control': message => moveControl(message),
  'query-table': message => answerTableQuery(message),
  'export-table': message => answerTableExport(message),
  'inspect-value': message => answerValueInspection(message),
  'export-columns': message => answerExportColumns(message),
  'check-sql': message => void answerSqlCheck(message),
  'check-r-packages': message => void answerRPackageCheck(message),
  'ask-r': message => void answerRQuestion(message),
  'redraw-chart': message => void answerChartQuery(message),
  'set-table-selection': message =>
    withTableSelectionGeneration(generationByCell.get(message.cellName), () =>
      tableSelections.set(message.cellName, message.rowIds, message.revision)
    ),
  'set-table-match': message =>
    withTableSelectionGeneration(generationByCell.get(message.cellName), () =>
      tableSelections.setMatch(message.cellName, message.match, message.revision)
    ),
  'stop-cell': message => stopLaneCell(message.cellName),
  'drop-cells': message => dropCells(message.names),
  'rename-cell': message => recordRename(message.from, message.to),
  'data-file': message => dataFiles.answer(message),
  'runtime-files': message => runtimeFiles?.receive(message.port)
};

const LANE_LANGUAGES = {
  typescript: undefined,
  sql: undefined,
  python: {
    canQueryNativeCharts: true,
    packageTransition: {
      readExecutionKey: execution => execution.pythonKey,
      readCurrentKey: () => pythonPackageKey,
      readReaders: execution => execution.pythonReaders,
      replace: replacePythonPackages
    },
    readShareReport: undefined,
    name: LANGUAGE_NAMES.py.name,
    checkInputs: undefined,
    loadSyntax: undefined,
    preload: 'speculative',
    start: events => createPythonLane(events, openWorkerRuntimeFiles),
    computeModulePath: computePythonModulePath,
    computeNotebookPath: computeNativeNotebookPath,
    listCellImports: listPythonCellImports,
    describeOutOfMemory,
    readLanguageInput(step) {
      return {language: LANGUAGES.py.runtimeName, packages: step.packages};
    },
    readPins: undefined,
    readPackageStore: undefined
  },
  r: {
    canQueryNativeCharts: undefined,
    packageTransition: undefined,
    readShareReport(step, shares) {
      return shares === undefined ? undefined : {source: step.source, shares};
    },
    name: LANGUAGE_NAMES.r.name,
    checkInputs: undefined,
    loadSyntax: undefined,
    preload: undefined,
    start: events => createRLane(events, openWorkerRuntimeFiles),
    computeModulePath: computeRNamespace,
    computeNotebookPath: computeNativeNotebookPath,
    listCellImports: listRCellImports,
    describeOutOfMemory: describeROutOfMemory,
    readLanguageInput(_step, imported, inputs, execution) {
      return {
        language: LANGUAGES.r.runtimeName,
        inputOrigins: computeRInputOrigins(
          imported.flatMap(({cellName, path}) => (inputs[path]?.language === 'r' ? [cellName] : [])),
          execution
        )
      };
    },
    readPins: readRPins,
    readPackageStore: readRPackageStore
  },
  lua: {
    canQueryNativeCharts: undefined,
    packageTransition: undefined,
    readShareReport: undefined,
    name: LANGUAGE_NAMES.lua.name,
    checkInputs: checkLuaValueProjection,
    loadSyntax: loadLuaParser,
    preload: 'admitted',
    start: events => createLuaLane(events),
    computeModulePath: cellName => `cell.${cellName}`,
    computeNotebookPath: computeLuaNotebookInputPath,
    listCellImports: listLuaCellImports,
    describeOutOfMemory: error => error,
    readLanguageInput: step => ({language: LANGUAGES.lua.runtimeName, packages: step.packages}),
    readPins: undefined,
    readPackageStore: undefined
  }
} satisfies {readonly [Language in LaneLanguage]: LaneLanguageInfo<Language>} & {
  readonly [Language in Exclude<RuntimeLanguage, LaneLanguage>]: undefined;
};

/*
 * Script.
 */

const parentOrigin = readParentOrigin(document, window.location.href);

const theme = signal(readStartTheme(window.location.href));

/** The device owns this preference, so the frame reads it itself. */
const reducedMotion = watchMedia(REDUCED_MOTION_QUERY);

/** Each live cell's visibility, shared by its runs until the cell is permanently dropped. */
const visibleByCell = new Map<string, StateSignal<boolean>>();

const viewByCell = new Map<string, MountedView>();

/** Theme follows retained output without keeping its document, binding or run alive. */
const themedDocuments = new Set<WeakRef<Document>>();

const moduleUrlByCell = new Map<string, string>();

/** Names the frames of an error's stack. */
const cellNameByModuleUrl = new Map<string, string>();

const runByCell = new Map<string, CellRun>();

/** The SQL check waiting or running, which a newer one drops before it starts. */
const sqlCheck: {controller: AbortController | undefined} = {controller: undefined};

const checkRPackages = createRPackageChecker(readPackageIndexInWorker);

const generationByCell = new Map<string, number>();

/**
 * Renames the host made that no run has committed yet: the host's name for each cell the runtime still
 * knows by its earlier name, and the reverse. Until a run commits them, the runtime reads and answers
 * the host by the host's names.
 */
const hostNameByCell = new Map<string, string>();
const cellByHostName = new Map<string, string>();

/** The name a renamed lane cell's objects still have in its Worker, until the cell runs again. */
const laneNameByCell = new Map<string, string>();

/** Each cell's exports from its last finished run, which a Python or R cell that imports it reads. */
const exportsByCell = new Map<string, SharedExports>();

/** The cell that ended a lane's Worker, which the reruns that follow leave for a run of its own. */
const heldBack = new Set<string>();

/** Stopped source steps that view remounts must not restart after lane recovery. */
const stoppedSteps = new Set<CellStep>();

/** Lost Worker objects need a fresh cascade even when an older source still has queued readers. */
let hasWorkerRecovery = false;

/** Shared wheel state changes only at an ordered Python step. */
let pythonPackageKey: string | undefined;

/**
 * Each lane, and its cells that finished in the Worker running now, whose objects only it holds.
 * Python may start before its first cell. Other lanes start when their first cell runs.
 */
const lanes = createLanes();

window.addEventListener('pagehide', event => {
  if (!event.persisted) {
    lanes.python.lane.dispose();
    disposeSqlRuntime();
  }
});

const outcomeByCell = new Map<string, StepOutcome>();

/** The latest run's cells, and the package modules its build pinned, which its reruns keep. */
const notebook: {
  runId: number;
  steps: readonly CellStep[];
  blockedCells: ReadonlySet<string>;
  captured: CapturedExecution | undefined;
  execution: ExecutionAuthority | undefined;
} = {
  runId: -1,
  steps: [],
  blockedCells: NO_HELD_CELLS,
  captured: undefined,
  execution: undefined
};

/** Explicit admission holds, distinct from off-screen clocks and stopped language work. */
const heldCells = new Set<string>();

/** Initial bodies not yet admitted, including cells waiting on held imports. */
const pendingStarts = new Set<string>();

const invalidated = new Map<string, RerunCause>();

/** Cells off screen that a tick would have run again, which run once they're back. */
const staleCells = new Set<string>();

/**
 * Open from a tick until the signal flush it caused has run, so a change it made is known as a
 * tick's. The flush is a microtask queued as the tick sets the first clock, so it runs before the one
 * that closes this.
 */
const tickWindow = {isOpen: false};

/** How many runs in a row each cell started itself. */
const selfRerunsByCell = new Map<string, number>();

/** The cells whose bodies the scheduler is running now, which a rename can't move. */
const runningSteps = new Set<string>();

/** Each exported signal's name, which a loop's problem names it by. */
const exportNameBySignal = new WeakMap<Signal<unknown>, string>();

/** Counts every cell run, so each run's modules name their own. */
const nextRunKey = {value: 0};
const chartIdentities = createChartIdentities(() => String(nextRunKey.value));

/**
 * The run whose body is running now, which owns what packages add to the page meanwhile, so it ends
 * with that run, and, for a TypeScript body, the controls an imported function it calls makes.
 */
const runningBody: {
  addDisposer: ((dispose: () => void) => void) | undefined;
  placer: ControlPlacer | undefined;
} = {addDisposer: undefined, placer: undefined};

/** Admissions stay ordered while the step scheduler owns body ordering and completion. */
const work = {tail: Promise.resolve()};

/** A host the runtime can't read stays unreadable, so the host hears it once. */
const unreadableHost = {isReported: false};

const pendingRuns = new Set<PendingRun>();
/** A named import's braces, ending where its `from` specifier starts. */
const NAMED_IMPORT_CLAUSE = /\bimport\s*\{([^{}]*)\}\s*from\s*$/;
const exportColumnCache = new WeakMap<SharedExports, Map<string, readonly string[] | undefined>>();
/** Each lane cell's exports still waiting for their JavaScript form, by its entry in `exportsByCell`. */
const deferredByExports = new WeakMap<SharedExports, DeferredExports>();
/** The newest manifest received, including one waiting behind earlier work. */
const admission: {latest: PendingRun | undefined} = {latest: undefined};
const activeBatches = new Set<ExecutionBatch>();
const runScheduler = createRunScheduler<ExecutableStep, ExecutionBatch, CellLanguage>({
  readLane: readLanguage,
  checkHasConflict: checkHasExecutionConflict,
  runStep,
  skipStep: skipScheduledStep,
  onActivityChange: reportSchedulerActivity
});
reportSchedulerActivity('idle');

const keptControlsByCell = new Map<string, readonly ControlSnapshot[]>();

/** The cells the host said are off screen. A cell it never measured counts as on screen. */
const hiddenCells = new Set<string>();

const selectionOrigin: {generation: number | undefined} = {generation: undefined};

/** The rows each reader picked from each cell's table, which outlive the runs that show them. */
const tableSelections = createTableSelections((change: DroppedPicks) => {
  const generation = selectionOrigin.generation;
  if (generation === undefined) {
    throw new Error('A table selection changed without its originating cell incarnation.');
  }
  if (change.kind === 'match') {
    postToHost(
      {
        type: 'table-match',
        name: change.name,
        match: change.match,
        droppedCount: change.droppedCount,
        revision: change.revision
      },
      generation
    );
    return;
  }
  postToHost(
    {
      type: 'table-selection',
      name: change.name,
      rowIds: [...change.rowIds],
      droppedCount: change.droppedCount,
      revision: change.revision
    },
    generation
  );
});

const logQueue = createLogQueue((name, generation, entries, omitted) =>
  postMessageToHost({type: 'cell-log', name, entries: [...entries], omitted}, generation)
);

/** The notebook's files, asked of the host, which the page's own `fetch` is guarded from reading. */
const dataFiles = createDataFiles(request => {
  const event = {...request, channel: RUNTIME_CHANNEL, type: 'read-data-file' as const};
  window.parent.postMessage({channel: RUNTIME_CHANNEL, event}, parentOrigin);
}, window.fetch.bind(window));

/** Python's and R's pinned files, through the shared runtime files origin when the host has one. */
const runtimeFiles = createSharedRuntimeFiles();

installLoopCheck();
dataFiles.guardFetch(window);
Object.defineProperty(globalThis, RUNTIME_BRIDGE_KEY, {
  value: {
    beginBody: (cellName: string, runKey: number) => readCellRun(cellName, runKey).beginBody(),
    readModule: (cellName: string, runKey: number, specifier: string) =>
      readCellRun(cellName, runKey).readModule(specifier),
    readSharedValues: (cellName: string) => exportsByCell.get(cellName)?.values,
    createConsole: createCellConsole,
    fetch: (cellName: string, runKey: number, input: RequestInfo | URL, init?: RequestInit) =>
      readCellRun(cellName, runKey).execution.files.fetch(input, init)
  }
});
setEffectErrorHandler(error => postToHost({type: 'uncaught', error: describeError(error)}));
window.addEventListener('error', event => postToHost({type: 'uncaught', error: describeError(event.error)}));
window.addEventListener('unhandledrejection', event =>
  postToHost({type: 'uncaught', error: describeError(event.reason)})
);
window.addEventListener('message', handleHostMessage);
// After the runtime's own listeners, so only what packages add from here on reaches the views.
const packageGlobals = createPackageGlobals(window, () => runningBody.addDisposer);
/** The styles packages write into this document, carried into every view the cells draw in. */
const packageStyles = createStyleMirror(document);
postToHost({type: 'ready'});

/*
 * Helpers.
 */

/** @throws When the URL names no theme, which the host always does. */
function readStartTheme(pageUrl: string): FrameTheme {
  const named = readFrameTheme(pageUrl);
  if (named === undefined) {
    throw new Error('This sandbox page names no theme to paint in, such as `?theme=light`.');
  }
  return named;
}

/** @sideEffect Listens for the query's changes for as long as the page lives. */
function watchMedia(query: string): Signal<boolean> {
  const list = window.matchMedia(query);
  const matches = signal(list.matches);
  list.addEventListener('change', () => matches.set(list.matches));
  return matches;
}

/**
 * A cell the host never measured counts as on screen.
 * @sideEffect Writes `visibleByCell`.
 */
function readVisible(cellName: string): StateSignal<boolean> {
  const known = visibleByCell.get(cellName);
  if (known !== undefined) {
    return known;
  }
  const visible = signal(!hiddenCells.has(cellName));
  visibleByCell.set(cellName, visible);
  return visible;
}

/** @sideEffect Attributes synchronous table resolution to the command or cell run that caused it. */
function withTableSelectionGeneration<Value>(generation: number | undefined, run: () => Value): Value {
  const previous = selectionOrigin.generation;
  selectionOrigin.generation = generation;
  try {
    return run();
  } finally {
    selectionOrigin.generation = previous;
  }
}

/**
 * A cell's message waits for that cell's log queued before it, so its lines arrive before it
 * finishes. Other cells' logs keep to their own batches. A message of no cell waits for every log.
 * @sideEffect Posts to the parent window.
 */
function postToHost(message: AsyncCellMessageBody, generation: number): void;
function postToHost(message: Exclude<RuntimeMessageBody, AsyncCellMessageBody>): void;
function postToHost(message: RuntimeMessageBody, generation?: number): void {
  if (message.type === 'run-finished') {
    logQueue.flush();
  } else if (checkIsCellResult(message)) {
    logQueue.flush(message.name);
  }
  postMessageToHost(message, generation);
}

function checkIsCellResult(
  message: RuntimeMessageBody
): message is Extract<RuntimeMessageBody, {readonly type: 'cell-finished' | 'cell-failed' | 'cell-skipped'}> {
  return (
    message.type === 'cell-finished' || message.type === 'cell-failed' || message.type === 'cell-skipped'
  );
}

/**
 * The opener of the shared runtime files origin, or undefined when the host has none, so a Worker reads
 * every file from its CDN and the host is never asked.
 */
function createSharedRuntimeFiles(): RuntimeFilesOpener | undefined {
  if (readRuntimeFileSource(window.location.href) !== 'shared') {
    return undefined;
  }
  return createRuntimeFilesOpener({
    request: () => postEventToHost({type: 'request-runtime-files'}),
    fetchUpstream: fetchPinnedFile,
    onFallback: (key, reason) =>
      postEventToHost({type: 'runtime-file-fallback', key, reason: reason.slice(0, MAX_ERROR_LENGTH)})
  });
}

/**
 * A port a new Worker reads its runtime files on, which the frame answers, or undefined without the
 * shared origin.
 */
function openWorkerRuntimeFiles(): MessagePort | undefined {
  if (runtimeFiles === undefined) {
    return undefined;
  }
  const channel = new MessageChannel();
  runtimeFiles.serve(channel.port1);
  return channel.port2;
}

/**
 * Posts a request or notice that belongs to no cell and no run.
 * @sideEffect Posts to the parent window.
 */
function postEventToHost(
  body:
    | {readonly type: 'request-runtime-files'}
    | {readonly type: 'runtime-file-fallback'; readonly key: string; readonly reason: string}
): void {
  window.parent.postMessage(
    {channel: RUNTIME_CHANNEL, event: {...body, channel: RUNTIME_CHANNEL}},
    parentOrigin
  );
}

/** @sideEffect Posts to the parent window. */
function postMessageToHost(message: RuntimeMessageBody, generation?: number): void {
  const event = {...readHostNames(message, generation), channel: RUNTIME_CHANNEL} as const;
  prepareCellResultEvent(event);
  if ('name' in message && !('runId' in message)) {
    postAsyncMessageToHost(event, generation);
    return;
  }
  if (message.type === 'run-finished') {
    const completion = readRunCompletion();
    window.parent.postMessage({channel: RUNTIME_CHANNEL, event, completion}, parentOrigin);
    return;
  }
  window.parent.postMessage({channel: RUNTIME_CHANNEL, event}, parentOrigin);
  pythonDiagnostics?.messagePosted(event);
}

/** @sideEffect Posts a cell event only with its originating incarnation. */
function postAsyncMessageToHost(event: RuntimeMessage, generation: number | undefined): void {
  if (generation === undefined) {
    throw new Error('An asynchronous cell event lost its originating incarnation.');
  }
  window.parent.postMessage({channel: RUNTIME_CHANNEL, event, generation}, parentOrigin);
  pythonDiagnostics?.messagePosted(event);
}

/** A cell's message by the name the host knows the cell by now. */
function readHostNames(message: RuntimeMessageBody, generation: number | undefined): RuntimeMessageBody {
  if (!('name' in message) || typeof message.name !== 'string') {
    return message;
  }
  const name = readHostName(readGenerationName(message.name, generation));
  return name === message.name ? message : ({...message, name} as RuntimeMessageBody);
}

function readGenerationName(cellName: string, generation: number | undefined): string {
  return generation === undefined ? cellName : readCurrentName(cellName, generation);
}

function readHostName(cellName: string): string {
  return hostNameByCell.get(cellName) ?? cellName;
}

function readRunCompletion() {
  const queued = new Map<number, Set<string>>();
  for (const {context, step} of runScheduler.readQueued()) {
    const runId = context.execution.runId;
    const names = queued.get(runId) ?? new Set<string>();
    names.add(readHostName(step.name));
    queued.set(runId, names);
  }
  return {
    currentRunId: notebook.execution?.runId,
    queued: [...queued].map(([runId, names]) => ({runId, names: [...names]}))
  };
}

/** @sideEffect Adds result-only retention and waiting presentation before transport admission. */
function prepareCellResultEvent(message: RuntimeMessageBody): void {
  switch (message.type) {
    case 'cell-finished':
      keepResultFileControls(message);
      return;
    case 'cell-failed':
      keepResultFileControls(message);
      markWaitingForFile(message);
      return;
    case 'cell-skipped':
      markWaitingForFile(message);
  }
}

/** @sideEffect Annotates an unsuccessful result with its first empty file dependency, if any. */
function markWaitingForFile(
  message: Extract<RuntimeMessageBody, {readonly type: 'cell-failed' | 'cell-skipped'}>
): void {
  const waitingForFile = readWaitingFile(message.name);
  if (waitingForFile !== undefined) {
    message.waitingForFile = waitingForFile;
  }
}

/** @sideEffect Retains the current owner's file choices after a body result is ready to publish. */
function keepResultFileControls(
  message: Extract<RuntimeMessageBody, {readonly type: 'cell-finished' | 'cell-failed'}>
): void {
  const hasFile =
    checkHasFileControls(message.controls) || checkHasFileControls(keptControlsByCell.get(message.name));
  if (!hasFile) {
    return;
  }
  const owner = runByCell.get(message.name);
  if (owner !== undefined) {
    keptControlsByCell.set(message.name, owner.controls.keep());
    owner.nativeFileStarts = [];
  }
}

function checkHasFileControls(controls: readonly {readonly kind: string}[] | undefined): boolean {
  return controls?.some(control => control.kind === 'file') ?? false;
}

/** Inspections and group labels share the cell's text log. Other methods stay in the browser console. */
function createCellConsole(cellName: string): Console {
  const cellRun = runByCell.get(cellName);
  const levels = new Map<PropertyKey, (...values: unknown[]) => void>(
    LOG_LEVELS.map(level => [
      level,
      (...values: unknown[]) => {
        if (cellRun !== undefined) {
          queueOwnLog(cellName, cellRun, level, values);
        }
      }
    ])
  );
  const log = levels.get('log')!;
  levels.set('table', value => log(value));
  levels.set('dir', value => log(value));
  levels.set('dirxml', log);
  levels.set('group', log);
  levels.set('groupCollapsed', log);
  return new Proxy(console, {get: (target, key) => levels.get(key) ?? Reflect.get(target, key)});
}

/** @sideEffect Queues a live run's log entry under its cell's current name. */
function queueOwnLog(cellName: string, cellRun: CellRun, level: LogLevel, values: readonly unknown[]): void {
  const name = readCurrentName(cellName, cellRun.generation);
  if (runByCell.get(name) === cellRun && !cellRun.readIsAbandoned()) {
    queueLog(name, cellRun.generation, level, values);
  }
}

/** @sideEffect Queues a cell's log entry, and writes it to the browser's console while it isn't a flood. */
function queueLog(cellName: string, generation: number, level: LogLevel, values: readonly unknown[]): void {
  if (logQueue.add(cellName, generation, level, values.map(describeLogArgument).join(' '))) {
    NATIVE_CONSOLE[level](`[cell:${cellName}]`, ...values);
  }
}

/** A value that throws as it is read, as a getter or proxy may, must not fail the log. */
function describeLogArgument(value: unknown): string {
  try {
    return formatLogArgument(value);
  } catch {
    return 'a value that throws as it is read';
  }
}

/** @sideEffect Acts on the host's message. */
function handleHostMessage(event: MessageEvent): void {
  if (!checkIsFromParent(event)) {
    return;
  }
  const parsed = v.safeParse(hostMessageSchema, event.data);
  if (!parsed.success) {
    reportUnreadable(event.data, parsed.issues[0].message);
    return;
  }
  handleParsedMessage(parsed.output);
}

/** @sideEffect Queues a run, moves a control or every playing clock on, or follows the page. */
function handleParsedMessage(message: HostMessage): void {
  // TypeScript can't tie each handler to its message type through the lookup.
  const handle = HOST_MESSAGE_HANDLERS[message.type] as (message: HostMessage) => void;
  handle(readRuntimeNames(message));
}

/** A message the host sent by a name the runtime hasn't committed yet, in the runtime's own names. */
function readRuntimeNames(message: HostMessage): HostMessage {
  if (cellByHostName.size === 0) {
    return message;
  }
  if (message.type === 'drop-cells') {
    return {...message, names: message.names.map(readRuntimeName)};
  }
  if ('cellName' in message) {
    return {...message, cellName: readRuntimeName(message.cellName)};
  }
  return message;
}

function readRuntimeName(hostName: string): string {
  return cellByHostName.get(hostName) ?? hostName;
}

/**
 * The host renamed a cell. The runtime keeps its run, values and graph, answers the host by the new
 * name at once, and commits the name with the next run, whose manifest carries the cell's new code
 * and its readers' rewritten code.
 * @sideEffect Writes the pending renames.
 */
function recordRename(from: string, to: string): void {
  const cellName = readRuntimeName(from);
  if (!generationByCell.has(cellName) || generationByCell.has(to)) {
    return;
  }
  cellByHostName.delete(from);
  if (to === cellName) {
    hostNameByCell.delete(cellName);
    return;
  }
  hostNameByCell.set(cellName, to);
  cellByHostName.set(to, cellName);
}

/** The cell the runtime knows by `cellName` now, for a run made before a rename committed. */
function readCurrentName(cellName: string, generation: number): string {
  if (generationByCell.get(cellName) === generation) {
    return cellName;
  }
  for (const [name, known] of generationByCell) {
    if (known === generation) {
      return name;
    }
  }
  return cellName;
}

/**
 * The documents go first, so a drawing that runs again on the signal reads colors for the new theme.
 * @sideEffect Recolors every view, and sets the `theme` signal.
 */
function setTheme(next: FrameTheme): void {
  for (const reference of themedDocuments) {
    const viewDocument = readThemedDocument(reference);
    if (viewDocument !== undefined) {
      applyViewTheme(viewDocument, next);
    }
  }
  theme.set(next);
}

/** @sideEffect Remembers one initialized document and prunes retired browsing contexts. */
function rememberViewTheme(viewDocument: Document): void {
  // Keep pruning after finding a duplicate rather than returning early.
  let isKnown = false;
  for (const reference of themedDocuments) {
    const known = readThemedDocument(reference);
    if (known === viewDocument) {
      isKnown = true;
    }
  }
  if (!isKnown) {
    themedDocuments.add(new WeakRef(viewDocument));
  }
}

/** @sideEffect Removes weak records for collected, removed or navigated documents. */
function pruneViewThemes(): void {
  for (const reference of themedDocuments) {
    readThemedDocument(reference);
  }
}

/** @sideEffect Prunes collected or retired document references. */
function readThemedDocument(reference: WeakRef<Document>): Document | undefined {
  const viewDocument = reference.deref();
  if (viewDocument !== undefined && checkIsCurrentViewDocument(viewDocument)) {
    return viewDocument;
  }
  themedDocuments.delete(reference);
  return undefined;
}

/** @sideEffect Reads the document's browsing context. */
function checkIsCurrentViewDocument(viewDocument: Document): boolean {
  const viewWindow = viewDocument.defaultView;
  if (viewWindow === null || viewWindow.closed) {
    return false;
  }
  try {
    return viewWindow.document === viewDocument;
  } catch {
    // Navigation can leave the old document's window on another origin.
    return false;
  }
}

/** @sideEffect Writes `hiddenCells` and the cell's `visible`, and runs a stale cell that's back on screen. */
function setVisible(cellName: string, isVisible: boolean): void {
  applyCellVisibility(cellName, isVisible ? 'visible' : 'hidden');
  if (notebook.captured?.roots.has(cellName)) {
    refreshCapturedVisibility();
  }
}

/** @sideEffect Updates visibility and schedules any stale body that becomes visible. */
function applyCellVisibility(cellName: string, visibility: 'visible' | 'hidden'): void {
  readVisible(cellName).set(visibility === 'visible');
  viewByCell.get(cellName)?.element.toggleAttribute('data-view-hidden', visibility === 'hidden');
  const owner = runByCell.get(cellName);
  if (owner !== undefined) {
    packageGlobals.setVisibility(owner.scope.addDisposer, visibility);
  }
  if (visibility === 'hidden') {
    hiddenCells.add(cellName);
    return;
  }
  hiddenCells.delete(cellName);
  if (staleCells.delete(cellName)) {
    queueRerun(cellName, 'change');
  }
}

/** @sideEffect Gives private clocks the combined visibility of their admitted public consumers. */
function refreshCapturedVisibility(): void {
  const captured = notebook.captured;
  if (captured === undefined) {
    return;
  }
  const visible = readCapturedDemand(captured, notebook.blockedCells, hiddenCells);
  applyDependencyVisibility(captured.graph.rootNames, visible);
}

/** @sideEffect Propagates admitted consumer visibility to the private execution owners. */
function applyDependencyVisibility(roots: ReadonlySet<string>, visible: ReadonlySet<string>): void {
  for (const step of notebook.steps) {
    if (!roots.has(step.name)) {
      applyCellVisibility(step.name, visible.has(step.name) ? 'visible' : 'hidden');
    }
  }
}

/**
 * A clock off screen holds still, so only the cells a reader can see run again on each frame.
 * @sideEffect Moves each visible cell's playing clocks on.
 */
function tickVisibleClocks(deltaMs: number): void {
  tickWindow.isOpen = true;
  for (const [cellName, cellRun] of runByCell) {
    if (!hiddenCells.has(cellName)) {
      cellRun.controls.tick(deltaMs);
    }
  }
  queueMicrotask(() => {
    tickWindow.isOpen = false;
  });
}

/**
 * A value the control can't take is a host bug, so it shows only in the console.
 * @sideEffect Sets the control's signal, or logs with `console.error`.
 */
function moveControl(message: Extract<HostMessage, {readonly type: 'set-control'}>): void {
  const cellRun = runByCell.get(message.cellName);
  const isTaken = cellRun?.controls.setControl(message.controlId, message.value);
  if (isTaken === false) {
    console.error(
      `The runtime got a value for control ${message.controlId} of cell:${message.cellName} that it can't take.`
    );
    return;
  }
  if (isTaken !== true || cellRun === undefined) {
    return;
  }
  acceptControlMove(message, cellRun);
}

/** @sideEffect Keeps a taken move, and runs again each body that must read it. */
function acceptControlMove(
  message: Extract<HostMessage, {readonly type: 'set-control'}>,
  cellRun: CellRun
): void {
  if (!checkIsFileChoice(message.value) && checkIsNativeLanguage(cellRun.language)) {
    acceptNativeValueMove(message.cellName, cellRun);
    return;
  }
  acceptFileControlMove(message, cellRun);
}

/** @sideEffect Keeps a native cell's moved value and runs its body again, which reads it. */
function acceptNativeValueMove(cellName: string, cellRun: CellRun): void {
  if (cellRun.readHasBodyEnded()) {
    keptControlsByCell.set(cellName, cellRun.controls.keep());
  }
  queueRerun(cellName, 'change');
}

/** @sideEffect Keeps an accepted file choice and schedules bodies that must read its new bytes. */
function acceptFileControlMove(
  message: Extract<HostMessage, {readonly type: 'set-control'}>,
  cellRun: CellRun
): void {
  if (!checkIsFileChoice(message.value)) {
    return;
  }
  if (cellRun.readHasBodyEnded()) {
    keptControlsByCell.set(message.cellName, cellRun.controls.keep());
  }
  if (checkNeedsFileBodyRun(cellRun)) {
    queueRerun(message.cellName, 'change');
  }
}

function checkIsFileChoice(value: ControlValue): value is Extract<ControlValue, {readonly files: unknown}> {
  return typeof value === 'object' && 'files' in value;
}

/** Native readers and unfinished script bodies must evaluate again to consume moved file bytes. */
function checkNeedsFileBodyRun(cellRun: CellRun): boolean {
  return checkIsNativeLanguage(cellRun.language) || !cellRun.readHasFinished();
}

function checkIsNativeLanguage(language: CellLanguage): language is LaneLanguage {
  return LANE_LANGUAGES[language] !== undefined;
}

/**
 * Answers a check of a query, after dropping any older check that hasn't started, since typing has
 * moved past it. A dropped or failed check answers with nothing.
 * @sideEffect Queues work on the SQL engine, which loads on the first check.
 */
async function answerSqlCheck(message: Extract<HostMessage, {readonly type: 'check-sql'}>): Promise<void> {
  sqlCheck.controller?.abort(new Error('A newer check replaced this one.'));
  const controller = new AbortController();
  sqlCheck.controller = controller;
  const answer = await checkSqlSource(message.source, message.tables, controller.signal).catch(
    (): SqlCheckAnswer => ({outcome: 'unchecked'})
  );
  if (sqlCheck.controller === controller) {
    sqlCheck.controller = undefined;
  }
  postToHost({type: 'sql-checked', requestId: message.requestId, answer});
}

/**
 * Answers from webR's index alone, outside the queue of runs, so a check never waits behind a running
 * cell and never starts R.
 * @sideEffect Starts a Worker that reads the index, on first need.
 */
async function answerRPackageCheck(
  message: Extract<HostMessage, {readonly type: 'check-r-packages'}>
): Promise<void> {
  const answer = await checkRPackages(message.names);
  postToHost({type: 'r-packages-checked', requestId: message.requestId, answer});
}

/**
 * Answers from R as the cell last ran, outside the queue of runs. R that hasn't started, or that's
 * running a cell, answers nothing, so a question never starts R and never waits on a run.
 * @sideEffect Asks the R Worker when it's idle.
 */
async function answerRQuestion(message: Extract<HostMessage, {readonly type: 'ask-r'}>): Promise<void> {
  const answer = await lanes.r.lane.askR(computeRNamespace(readLaneName(message.cellName)), message.question);
  postToHost({type: 'r-answered', requestId: message.requestId, answer});
}

/** @sideEffect Answers only against the current table and, for chart points, its current control. */
function answerTableQuery(message: Extract<HostMessage, {readonly type: 'query-table'}>): void {
  const page = readRequestedTablePage(message.cellName, message.query);
  postToHost({type: 'table-page', requestId: message.requestId, page});
}

/** @sideEffect Answers with the cell's current table, as a query of it would read it. */
function answerTableExport(message: Extract<HostMessage, {readonly type: 'export-table'}>): void {
  const table = readQueryableTable(runByCell.get(message.cellName));
  const json = table === undefined ? undefined : computeRecordedTableJson(table);
  postToHost({type: 'table-exported', requestId: message.requestId, json});
}

/** @sideEffect Answers with one level of a cell's export, as its last finished run left it. */
function answerValueInspection(message: Extract<HostMessage, {readonly type: 'inspect-value'}>): void {
  const level = readInspectedLevel(message.cellName, message.exportName, message.path);
  postToHost({type: 'value-inspected', requestId: message.requestId, level});
}

function readInspectedLevel(cellName: string, exportName: string, path: readonly number[]): InspectedLevel {
  // A cell this runtime holds no exports of, as after a restart or a package change cleared them, has
  // nothing to open until it runs again, which the page hears as a new run.
  const shared = exportsByCell.get(cellName);
  const value = shared === undefined ? undefined : readSharedOrPreview(shared, exportName);
  if (value === undefined) {
    return {outcome: 'gone'};
  }
  return inspectLevel(value.value, path);
}

function answerExportColumns(message: Extract<HostMessage, {readonly type: 'export-columns'}>): void {
  const shared = exportsByCell.get(message.cellName);
  const columns = shared === undefined ? undefined : readCachedExportColumns(shared, message.exportName);
  postToHost({type: 'export-columns-read', requestId: message.requestId, columns});
}

function readCachedExportColumns(shared: SharedExports, name: string): readonly string[] | undefined {
  const cache = readExportColumnCache(shared);
  if (cache.has(name)) {
    return cache.get(name);
  }
  const columns = readExportColumnNames(readSharedOrPreview(shared, name)?.value);
  cache.set(name, columns);
  return columns;
}

function readExportColumnCache(shared: SharedExports): Map<string, readonly string[] | undefined> {
  const known = exportColumnCache.get(shared);
  if (known !== undefined) {
    return known;
  }
  const cache = new Map<string, readonly string[] | undefined>();
  exportColumnCache.set(shared, cache);
  return cache;
}

function readRequestedTablePage(cellName: string, query: TableQuery): TablePage | undefined {
  const cellRun = runByCell.get(cellName);
  const table = readQueryableTable(cellRun);
  if (cellRun === undefined || table === undefined) {
    return undefined;
  }
  if (query.pointProjection === undefined) {
    return queryTableData(table, query, tableSelections.readPicked(cellName));
  }
  return readProjectedTablePage(cellRun, table, query, query.pointProjection);
}

/** A pending package transition retires public queries without destroying an earlier reader's objects. */
function readQueryableTable(owner: CellRun | undefined): TableData | undefined {
  if (owner === undefined || checkHasPendingPackageTransition(owner)) {
    return undefined;
  }
  return owner.readTable();
}

function checkHasPendingPackageTransition(owner: CellRun): boolean {
  const transition = readPackageTransition(owner);
  return (
    transition !== undefined &&
    runScheduler.has(
      (batch, step) =>
        readPackageTransition(step) === transition &&
        transition.readExecutionKey(batch.execution) !== transition.readExecutionKey(owner.execution)
    )
  );
}

function readProjectedTablePage(
  cellRun: CellRun,
  table: TableData,
  query: TableQuery,
  projection: ChartPointProjection
): TablePage | undefined {
  const picked = readChartTablePick(cellRun, table, projection);
  if (picked === undefined) {
    return undefined;
  }
  return queryTableData(table, query, picked);
}

function readChartTablePick(
  cellRun: CellRun,
  table: TableData,
  projection: ChartPointProjection
): ReadonlySet<number> | undefined {
  const control = readChartTableControl(cellRun, table, projection);
  if (control === undefined) {
    return undefined;
  }
  if (projection.only?.some(point => point.series !== 0 || point.index >= table.rowCount)) {
    return undefined;
  }
  const axisIndex = control.axes.findIndex(axis => axis.kind === 'point' || axis.kind === 'points');
  return readPickedPointRows(control.value[axisIndex]);
}

function readChartTableControl(
  cellRun: CellRun,
  table: TableData,
  projection: ChartPointProjection
): ChartPickControl | undefined {
  const display = cellRun.readDisplay();
  if (display === undefined || display.kind === 'table') {
    return undefined;
  }
  if (!checkMatchesChartTable(display, table, projection)) {
    return undefined;
  }
  return readChartPointControl(cellRun.controls.read(projection.controlId), table, projection);
}

function checkMatchesChartTable(
  display: FigureValue,
  table: TableData,
  projection: ChartPointProjection
): boolean {
  const {data, pick} = display;
  if (data === undefined || pick === undefined) {
    return false;
  }
  if (data.tableId !== table.tableId) {
    return false;
  }
  return checkMatchesChartProjection(pick, data.tableId, projection);
}

function checkMatchesChartProjection(
  pick: DisplayPick,
  tableId: number,
  projection: ChartPointProjection
): boolean {
  return (
    tableId === projection.tableId &&
    pick.controlId === projection.controlId &&
    pick.bindingId === projection.bindingId
  );
}

function readChartPointControl(
  control: ControlDescriptor | undefined,
  table: TableData,
  projection: ChartPointProjection
): ChartPickControl | undefined {
  if (!checkIsChartPickControl(control)) {
    return undefined;
  }
  if (control.bindingId !== projection.bindingId || control.rowCount !== table.rowCount) {
    return undefined;
  }
  return control;
}

function readPickedPointRows(part: ChartPickPart | undefined): ReadonlySet<number> | undefined {
  if (part === undefined) {
    return undefined;
  }
  if (part.kind === 'all') {
    return new Set<number>();
  }
  return readExplicitPointRows(part);
}

function checkIsChartPickControl(control: ControlDescriptor | undefined): control is ChartPickControl {
  return control?.kind === 'chartPick';
}

function readExplicitPointRows(part: ChartPickPart): ReadonlySet<number> | undefined {
  if (part.kind === 'point') {
    return new Set<number>().add(part.point.index);
  }
  if (part.kind === 'points') {
    return collectPointRows(part.points);
  }
  return undefined;
}

function collectPointRows(points: readonly ChartPoint[]): ReadonlySet<number> {
  const picked = new Set<number>();
  for (const point of points) {
    picked.add(point.index);
  }
  return picked;
}

/** @sideEffect Redraws only the figure and incarnation named by the checked request. */
async function answerChartQuery(message: ChartQuery): Promise<void> {
  const owner = readChartOwner(message);
  if (owner === undefined) {
    postChartAnswer(message, undefined, undefined);
    return;
  }
  try {
    const redraw = await lanes.python.lane.redrawChart(
      readLaneName(message.cellName),
      message.generation,
      message.chartId,
      message.limits
    );
    commitChartRedraw(message, owner, redraw);
  } catch (error) {
    postChartAnswer(message, undefined, readChartOwner(message) === owner ? describeError(error) : undefined);
  }
}

/** @sideEffect Commits a redraw only while its original owner remains current. */
function commitChartRedraw(message: ChartQuery, owner: CellRun, redraw: ChartRedraw | undefined): void {
  if (readChartOwner(message) !== owner) {
    postChartAnswer(message, undefined, undefined);
    return;
  }
  if (redraw !== undefined) {
    owner.nativeDisplay = redraw;
  }
  postChartAnswer(message, redraw, undefined);
}

function readChartOwner(message: ChartQuery): CellRun | undefined {
  const owner = findNativeChartOwner(message.cellName);
  if (owner === undefined) {
    return undefined;
  }
  if (!checkIsCurrentChartGeneration(owner, message)) {
    return undefined;
  }
  return checkOwnsRetainedChart(owner.nativeDisplay, message.chartId) ? owner : undefined;
}

function findNativeChartOwner(cellName: string): CellRun | undefined {
  const owner = runByCell.get(cellName);
  return owner !== undefined && readLaneInfo(owner)?.canQueryNativeCharts === true ? owner : undefined;
}

/** A retained native figure belongs to both the live run and the host's incarnation. */
function checkIsCurrentChartGeneration(owner: CellRun, message: ChartQuery): boolean {
  return (
    !owner.readIsAbandoned() &&
    owner.generation === message.generation &&
    generationByCell.get(message.cellName) === message.generation
  );
}

function checkOwnsRetainedChart(display: FigureValue | undefined, chartId: number): boolean {
  return display?.kind === 'svg' && display.chartId === chartId;
}

/** @sideEffect Answers a chart question without publishing another cell completion. */
function postChartAnswer(
  message: ChartQuery,
  redraw: ChartRedraw | undefined,
  error: string | undefined
): void {
  window.parent.postMessage(
    {
      channel: RUNTIME_CHANNEL,
      generation: message.generation,
      event: {
        channel: RUNTIME_CHANNEL,
        type: 'chart-redrawn',
        requestId: message.requestId,
        name: message.cellName,
        chartId: message.chartId,
        redraw,
        error
      }
    },
    parentOrigin
  );
}

/**
 * A message a script made up, as `dispatchEvent` can, or from any other window or origin, isn't the host's.
 */
function checkIsFromParent(event: MessageEvent): boolean {
  return event.isTrusted && event.origin === parentOrigin && event.source === window.parent;
}

/**
 * Other channels are not the host's, so only Typerion's own unreadable message is a bug. The schema's
 * reason goes to the console, and the host hears only the cause, in its own words.
 * @sideEffect Logs with `console.error`, and tells the host the first time.
 */
function reportUnreadable(data: unknown, reason: string): void {
  if ((data as {readonly channel?: unknown} | undefined)?.channel !== RUNTIME_CHANNEL) {
    return;
  }
  console.error(`The runtime got a message from its host that it can't read: ${reason}`);
  if (unreadableHost.isReported) {
    return;
  }
  unreadableHost.isReported = true;
  postToHost({type: 'uncaught', error: RUN_REJECTED, cause: 'unreadable-host-message'});
}

/** @sideEffect Orders admission and reports failures without waiting for unrelated bodies. */
function queueWork(job: () => void | Promise<void>): void {
  work.tail = work.tail.then(job).catch(reportWorkFailure);
}

/** @sideEffect Posts an unexpected runtime failure. */
function reportWorkFailure(error: unknown): void {
  postToHost({type: 'uncaught', error: describeError(error)});
}

/** @sideEffect Holds the queued cells so a drop can remove them before the run starts. */
function queueNotebook(message: Extract<HostMessage, {readonly type: 'run'}>): void {
  const pending: PendingRun = {
    runId: message.runId,
    cells: message.cells,
    cellGenerations: message.cellGenerations,
    heldCells: message.heldCells ?? NO_CELL_NAMES,
    execute: message.execute,
    dependencies: message.dependencies,
    moduleUrlByPackage: message.moduleUrlByPackage,
    packageStores: message.packageStores,
    files: message.files,
    renames: new Map(hostNameByCell)
  };
  admission.latest = pending;
  pendingRuns.add(pending);
  consumeQueuedInvalidations(message);
  queueWork(async () => {
    try {
      await runNotebook(pending);
    } finally {
      pendingRuns.delete(pending);
    }
  });
}

/** @sideEffect Starts only the latest admitted manifest's engine, or waits for its admission. */
function preloadEngine(runId: number, language: PreloadLanguage): void {
  const pending = admission.latest;
  if (pending?.runId !== runId || !checkCanPreload(pending, language)) {
    return;
  }
  startOrQueueEnginePreload(pending, language);
}

function startOrQueueEnginePreload(pending: PendingRun, language: PreloadLanguage): void {
  if (notebook.runId === pending.runId) {
    lanes[language].lane.preload();
    return;
  }
  pending.preloads ??= new Set();
  pending.preloads.add(language);
}

function checkCanPreload(pending: PendingRun, language: PreloadLanguage): boolean {
  if (LANE_LANGUAGES[language].preload === 'speculative') {
    return true;
  }
  if (pending.cells.some(cell => 'language' in cell && cell.language === language)) {
    return true;
  }
  return (
    pending.dependencies?.notebooks.some(notebook =>
      notebook.cells.some(cell => cell.language === language)
    ) === true
  );
}

/** @sideEffect Coalesces this request's invalidations before earlier queued reactive work starts. */
function consumeQueuedInvalidations(message: Extract<HostMessage, {readonly type: 'run'}>): void {
  if (message.execute === undefined) {
    for (const cell of message.cells) {
      consumeCellInvalidation(cell.name);
    }
    return;
  }
  for (const name of message.execute) {
    consumeCellInvalidation(name);
  }
}

/** @sideEffect Consumes a cell's pending reactive work without touching another cell's work. */
function consumeCellInvalidation(name: string): void {
  invalidated.delete(name);
  staleCells.delete(name);
}

/** @sideEffect Queues initial execution against the request's captured manifest and incarnations. */
function queueCellStart(message: Extract<HostMessage, {readonly type: 'start-cells'}>): void {
  queueWork(() => {
    if (notebook.runId !== message.runId || !releaseHeldCells(message.cellGenerations)) {
      return;
    }
    refreshHeldCells();
    const steps = notebook.steps.filter(step => pendingStarts.has(step.name) && checkCanExecuteStep(step));
    consumeAdmittedInvalidations(steps);
    void runSteps(readCurrentExecution(), steps, 'start').catch(reportWorkFailure);
  });
}

/** @sideEffect Consumes only ready steps' preexisting invalidations before their bodies can await. */
function consumeAdmittedInvalidations(steps: readonly CellStep[]): void {
  for (const step of steps) {
    if (notebook.blockedCells.has(step.name)) {
      continue;
    }
    consumeCellInvalidation(step.name);
    selfRerunsByCell.delete(step.name);
  }
}

/**
 * A reached cell needs its complete input closure, while unrelated held work remains deferred.
 * @sideEffect Removes reached initial holds.
 */
function releaseHeldCells(targets: readonly CellGeneration[]): boolean {
  const reached = readPendingTargets(targets);
  if (reached.size === 0) {
    return false;
  }
  expandCellInputs(reached, readCellInputGraph());
  for (const name of reached) {
    heldCells.delete(name);
  }
  return true;
}

function readPendingTargets(targets: readonly CellGeneration[]): Set<string> {
  const names = new Set<string>();
  for (const target of targets) {
    const name = readRuntimeName(target.name);
    if (generationByCell.get(name) === target.generation && pendingStarts.has(name)) {
      names.add(name);
    }
  }
  return names;
}

function readCellInputGraph(): ReadonlyMap<string, readonly string[]> {
  const inputs = new Map<string, readonly string[]>();
  for (const step of notebook.steps) {
    inputs.set(step.name, step.cellImports ?? NO_CELL_NAMES);
  }
  return inputs;
}

/**
 * A deep input chain uses Set iteration rather than the call stack or a second work list.
 * @sideEffect Expands `reached`.
 */
function expandCellInputs(reached: Set<string>, inputsByName: ReadonlyMap<string, readonly string[]>): void {
  for (const name of reached) {
    for (const imported of inputsByName.get(name) ?? NO_CELL_NAMES) {
      reached.add(imported);
    }
  }
}

/**
 * A deferred cell that has run keeps its run, frame and output until a run executes it again, so a
 * cell held for an error above it still shows what it last showed.
 * @sideEffect Resets initial admission and clears what a deferred cell that never ran left behind.
 */
function prepareInitialSteps(names: readonly string[]): void {
  heldCells.clear();
  pendingStarts.clear();
  for (const name of names.filter(held => generationByCell.has(held))) {
    heldCells.add(name);
  }
  refreshHeldCells();
  for (const name of notebook.blockedCells) {
    pendingStarts.add(name);
  }
  for (const name of [...notebook.blockedCells].filter(deferred => !runByCell.has(deferred))) {
    dropCell(name);
  }
}

/** @sideEffect Recomputes only the dependency closure affected by initial admission holds. */
function refreshHeldCells(): void {
  retainNonExecutableHolds();
  let blocked: ReadonlySet<string> = NO_HELD_CELLS;
  if (heldCells.size > 0) {
    const causes = new Map<string, RerunCause>();
    for (const name of heldCells) {
      causes.set(name, 'change');
    }
    blocked = planRerun(notebook.steps, causes, ignoreHoldVisibility).toRun;
  }
  const captured = notebook.captured;
  if (captured !== undefined) {
    blocked = readDeferredDependencies(captured, blocked);
  }
  notebook.blockedCells = blocked;
  refreshCapturedVisibility();
  refreshExecutionAuthorities();
}

/** @sideEffect Keeps non-executable owners held even after explicit starts release ordinary holds. */
function retainNonExecutableHolds(): void {
  for (const step of notebook.steps) {
    if ('kind' in step) {
      heldCells.add(step.name);
    }
  }
}

function readCapturedDemand(
  captured: CapturedExecution,
  blocked: ReadonlySet<string>,
  hidden: ReadonlySet<string>
): ReadonlySet<string> {
  const demanded = new Set(captured.roots);
  for (const name of blocked) {
    demanded.delete(name);
  }
  for (const name of hidden) {
    demanded.delete(name);
  }
  expandCellInputs(demanded, captured.graph.inputsByCell);
  return demanded;
}

function readDeferredDependencies(
  captured: CapturedExecution,
  blocked: ReadonlySet<string>
): ReadonlySet<string> {
  const demanded = readCapturedDemand(captured, blocked, NO_HELD_CELLS);
  const deferred = new Set(blocked);
  for (const step of notebook.steps) {
    if (!captured.graph.rootNames.has(step.name) && !demanded.has(step.name)) {
      deferred.add(step.name);
    }
  }
  return deferred;
}

/** Initial admission is independent of the clock's scroll-visibility policy. */
function ignoreHoldVisibility(): boolean {
  return false;
}

/**
 * A request owns its manifest and incarnations, including while that manifest is still queued.
 * Retired targets are discarded rather than resolved by name against a replacement.
 * @sideEffect Queues selective execution, consuming only invalidations its selected steps satisfy.
 */
function queueViewRemount(message: Extract<HostMessage, {readonly type: 'remount-views'}>): void {
  queueWork(() => {
    const steps = prepareViewRemount(message);
    if (steps === undefined) {
      return;
    }
    void runSteps(readCurrentExecution(), steps, 'remount').catch(reportWorkFailure);
  });
}

/** @sideEffect Consumes only preexisting invalidations covered by this current-manifest plan. */
function prepareViewRemount(
  message: Extract<HostMessage, {readonly type: 'remount-views'}>
): readonly CellStep[] | undefined {
  if (notebook.runId !== message.runId) {
    return undefined;
  }
  const targets = readViewRemountTargets(message.cellGenerations);
  const plan = planRerun(notebook.steps, targets, cellName => hiddenCells.has(cellName));
  const steps = notebook.steps.filter(
    step =>
      plan.toRun.has(step.name) &&
      (!heldBack.has(step.name) || targets.has(step.name)) &&
      !stoppedSteps.has(step)
  );
  consumeAdmittedInvalidations(steps);
  return steps;
}

/** Resolves request incarnations only against view owners in the complete current manifest. */
function readViewRemountTargets(cellGenerations: readonly CellGeneration[]): ReadonlyMap<string, RerunCause> {
  const requested = new Map(cellGenerations.map(cell => [readRuntimeName(cell.name), cell.generation]));
  const targets = new Map<string, RerunCause>();
  for (const step of notebook.steps) {
    if (checkOwnsViewFrame(step) && requested.get(step.name) === generationByCell.get(step.name)) {
      targets.set(step.name, 'change');
    }
  }
  return targets;
}

/** @sideEffect Admits a complete manifest and reports this request's completion independently. */
async function runNotebook(pending: PendingRun): Promise<void> {
  const prepared = await prepareNotebookRun(pending);
  if (prepared === undefined) {
    return;
  }
  const executing = readExecutingSteps(prepared);
  const execution = createExecutionAuthority(pending, prepared);
  commitNotebookRun(pending, prepared, execution);
  if (pending.preloads !== undefined) {
    for (const language of pending.preloads) {
      preloadEngine(pending.runId, language);
    }
  }
  warmQueryEngine(executing);
  consumeAdmittedInvalidations(executing);
  void runSteps(execution, executing, 'source')
    .then(() => postToHost({type: 'run-finished', runId: pending.runId}))
    .catch(reportWorkFailure);
}

/**
 * SQL's engine loads while the cells above a run's queries work, rather than after them.
 * @sideEffect Starts loading SQL's engine when `steps` hold a query.
 */
function warmQueryEngine(steps: readonly CellStep[]): void {
  if (steps.some(step => 'language' in step && isQueryCell(step))) {
    warmSqlRuntime();
  }
}

/** @sideEffect Captures the run's file reader and updates the package fetch guard's diagnostics. */
function createExecutionAuthority(pending: PendingRun, prepared: PreparedNotebookRun): ExecutionAuthority {
  return {
    runId: pending.runId,
    steps: prepared.steps,
    readerControlCells: computeReaderControlCells(prepared.steps),
    rootNames: prepared.captured?.graph.rootNames ?? prepared.names,
    generations: new Map(pending.cellGenerations.map(cell => [cell.name, cell.generation])),
    files: dataFiles.setRun(pending.runId, pending.files),
    moduleUrlByPackage: new Map(Object.entries(pending.moduleUrlByPackage)),
    packageStores: pending.packageStores,
    captured: prepared.captured,
    graph: prepared.captured?.graph,
    pythonKey: computePythonPackageKey(prepared.steps),
    pythonReaders: computePythonReaders(prepared.steps),
    liveNames: prepared.names,
    readyNames: prepared.names
  };
}

function readCurrentExecution(): ExecutionAuthority {
  const execution = notebook.execution;
  if (execution === undefined) {
    throw new Error('No notebook execution has been admitted.');
  }
  return execution;
}

function readExecutionGeneration(execution: ExecutionAuthority, name: string): number {
  const generation = execution.generations.get(name);
  if (generation === undefined) {
    throw new Error(`cell:${name}'s run has no originating incarnation.`);
  }
  return generation;
}

/** @sideEffect Applies retirement and current admission holds to outstanding execution rights. */
function refreshExecutionAuthorities(): void {
  const executions = readExecutionAuthorities();
  for (const execution of executions) {
    refreshExecutionAuthority(execution);
  }
  runScheduler.prune((batch, step) => !batch.execution.readyNames.has(step.name));
}

function readExecutionAuthorities(): ReadonlySet<ExecutionAuthority> {
  const executions = new Set<ExecutionAuthority>();
  if (notebook.execution !== undefined) {
    executions.add(notebook.execution);
  }
  for (const batch of activeBatches) {
    executions.add(batch.execution);
  }
  for (const owner of runByCell.values()) {
    executions.add(owner.execution);
  }
  return executions;
}

/** @sideEffect Updates only liveness, never the execution's captured value or file authority. */
function refreshExecutionAuthority(execution: ExecutionAuthority): void {
  const {liveRoots, blockedRoots} = computeExecutionRoots(execution);
  execution.liveNames = computeAuthorityNames(execution, liveRoots);
  if (blockedRoots.size === 0) {
    execution.readyNames = execution.liveNames;
    return;
  }
  const blocked = planRerun(execution.steps, blockedRoots, ignoreHoldVisibility).toRun;
  const readyRoots = new Set([...liveRoots].filter(name => !blocked.has(name)));
  execution.readyNames = computeAuthorityNames(execution, readyRoots);
}

function checkHasExecutionGeneration(execution: ExecutionAuthority, name: string): boolean {
  const generation = execution.generations.get(name);
  return generation !== undefined && generationByCell.get(name) === generation;
}

function computeExecutionRoots(execution: ExecutionAuthority) {
  const liveRoots = new Set<string>();
  const blockedRoots = new Map<string, RerunCause>();
  for (const name of execution.rootNames) {
    if (!checkHasExecutionGeneration(execution, name)) {
      continue;
    }
    liveRoots.add(name);
    if (notebook.blockedCells.has(name)) {
      blockedRoots.set(name, 'change');
    }
  }
  return {liveRoots, blockedRoots};
}

function computeAuthorityNames(
  execution: ExecutionAuthority,
  roots: ReadonlySet<string>
): ReadonlySet<string> {
  if (execution.graph === undefined) {
    return roots;
  }
  const names = new Set(roots);
  expandCellInputs(names, execution.graph.inputsByCell);
  for (const name of execution.rootNames) {
    if (!roots.has(name)) {
      names.delete(name);
    }
  }
  return names;
}

function computeRetainedExecutionNames(): ReadonlySet<string> {
  const names = new Set(notebook.steps.map(step => step.name));
  for (const batch of activeBatches) {
    for (const name of batch.execution.liveNames) {
      names.add(name);
    }
  }
  retainOwnedExecutionNames(names);
  return names;
}

function readOwnedExecutionRoots(): ReadonlyMap<ExecutionAuthority, ReadonlySet<string>> {
  const rootsByExecution = new Map<ExecutionAuthority, Set<string>>();
  for (const [name, owner] of runByCell) {
    if (!checkIsLiveExecutionRoot(owner.execution, name)) {
      continue;
    }
    const roots = rootsByExecution.get(owner.execution) ?? new Set<string>();
    roots.add(name);
    rootsByExecution.set(owner.execution, roots);
  }
  return rootsByExecution;
}

/** @sideEffect Adds the live roots and private inputs of kept executions to `names`. */
function retainOwnedExecutionNames(names: Set<string>): void {
  const rootsByExecution = readOwnedExecutionRoots();
  for (const [execution, roots] of rootsByExecution) {
    for (const name of computeAuthorityNames(execution, roots)) {
      names.add(name);
    }
  }
}

function checkIsLiveExecutionRoot(execution: ExecutionAuthority, name: string): boolean {
  return execution.rootNames.has(name) && execution.liveNames.has(name);
}

/** @sideEffect Reports refused admission without replacing live owners or executing a body. */
async function prepareNotebookRun(pending: PendingRun): Promise<PreparedNotebookRun | undefined> {
  try {
    // A pending drop must settle before capture; loaded syntax scans do not yield to another event.
    const cells = [
      ...pending.cells,
      ...(pending.dependencies?.notebooks.flatMap(notebook => notebook.cells) ?? [])
    ];
    for (const loadSyntax of new Set(cells.map(readSyntaxLoader).filter(load => load !== undefined))) {
      await loadSyntax();
    }
    return await computePreparedNotebookRun(pending, await prepareCapturedExecution(pending));
  } catch (error) {
    reportCapturedAdmissionFailure(pending, error);
    return undefined;
  }
}

function readSyntaxLoader(cell: RunCell | {readonly language?: RuntimeLanguage}) {
  return 'language' in cell ? LANE_LANGUAGES[cell.language ?? 'typescript']?.loadSyntax : undefined;
}

async function computePreparedNotebookRun(
  pending: PendingRun,
  captured: CapturedExecution | undefined
): Promise<PreparedNotebookRun> {
  const cells = captured?.graph.cells ?? pending.cells;
  const names = captured?.graph.names ?? new Set(cells.map(cell => cell.name));
  const steps = await Promise.all(cells.map(cell => computeStep(cell, names, captured)));
  const executed = readNotebookExecution(pending, steps, captured?.graph.rootNames ?? names);
  return {captured, names, steps, executed};
}

function readNotebookExecution(
  pending: PendingRun,
  steps: readonly ExecutionCell[],
  rootNames: ReadonlySet<string>
): ReadonlySet<string> | undefined {
  if (pending.execute === undefined) {
    return undefined;
  }
  const selection: ExecutionSelection = {
    execute: pending.execute,
    heldCells: pending.heldCells,
    rootNames,
    readHasFinished: checkHasFinishedCell
  };
  return planExecution(steps, selection);
}

function checkHasFinishedCell(name: string): boolean {
  return outcomeByCell.get(readRuntimeName(name)) === 'finished';
}

function readExecutingSteps(prepared: PreparedNotebookRun): readonly CellStep[] {
  const {executed, steps} = prepared;
  if (executed === undefined) {
    return steps;
  }
  if (executed.size === 0) {
    return NO_CELL_STEPS;
  }
  return steps.filter(step => executed.has(step.name));
}

/** @sideEffect Replaces manifest metadata while retaining every unchanged live owner. */
function commitNotebookRun(
  pending: PendingRun,
  prepared: PreparedNotebookRun,
  execution: ExecutionAuthority
): void {
  const restarted = commitRenames(pending.renames, execution);
  replaceCapturedExecution(prepared.captured);
  replaceCellGenerations(pending.cellGenerations);
  notebook.runId = pending.runId;
  notebook.steps = prepared.steps;
  notebook.execution = execution;
  stoppedSteps.clear();
  prepareInitialSteps(pending.heldCells);
  retirePreviousCells(computeRetainedExecutionNames());
  releaseTakenLaneNames(prepared.names);
  for (const name of restarted) {
    if (prepared.names.has(name)) {
      queueRerun(name, 'change');
    }
  }
}

/**
 * Commits the renames the host made before this run. Each cell keeps its result and stays reactive
 * under its new name without running. A cell still running starts again under its new name, since a
 * body can't move while it runs.
 * @sideEffect Moves the renamed cells' records, and returns the cells to run again.
 */
function commitRenames(
  renames: ReadonlyMap<string, string>,
  execution: ExecutionAuthority
): readonly string[] {
  return [...renames].flatMap(([from, to]) => {
    if (!generationByCell.has(from)) {
      return [];
    }
    commitHostName(from, to);
    if (checkIsBusy(from)) {
      restartRenamed(from, to);
      return [to];
    }
    moveCellRecords(from, to, execution);
    return [];
  });
}

/** @sideEffect Ends the host's pending rename, or keeps a later one the host made since as pending. */
function commitHostName(from: string, to: string): void {
  const hostName = readHostName(from);
  hostNameByCell.delete(from);
  cellByHostName.delete(hostName);
  if (hostName !== to) {
    hostNameByCell.set(to, hostName);
    cellByHostName.set(hostName, to);
  }
}

/**
 * A body still running can't move, so the cell lets it go and runs again under its new name, with the
 * reader's controls, picks and visibility where they stood.
 * @sideEffect Drops `from`'s run and moves its reader state to `to`.
 */
function restartRenamed(from: string, to: string): void {
  // A body under way began from the choices its last run left, which `stopCellRun` kept as it began.
  const kept = keptControlsByCell.get(from) ?? runByCell.get(from)?.controls.keep();
  tableSelections.rename(from, to);
  moveRecord(visibleByCell, from, to);
  moveMember(hiddenCells, from, to);
  dropCells([from]);
  if (kept !== undefined) {
    keptControlsByCell.set(to, kept);
  }
}

function checkIsBusy(cellName: string): boolean {
  return (
    runningSteps.has(cellName) ||
    runScheduler.readQueued().some(({step}) => step.name === cellName) ||
    pendingStarts.has(cellName)
  );
}

/** @sideEffect Moves every record the runtime keeps of `from` to `to`, with its live run. */
function moveCellRecords(from: string, to: string, execution: ExecutionAuthority): void {
  const owner = runByCell.get(from);
  if (owner !== undefined) {
    owner.execution = execution;
  }
  // Each record keyed by cell, which the renamed cell keeps under its new name.
  for (const records of [
    runByCell,
    outcomeByCell,
    exportsByCell,
    moduleUrlByCell,
    viewByCell,
    visibleByCell,
    keptControlsByCell,
    invalidated,
    selfRerunsByCell,
    generationByCell
  ] as Map<string, unknown>[]) {
    moveRecord(records, from, to);
  }
  for (const names of [hiddenCells, heldCells, staleCells, heldBack]) {
    moveMember(names, from, to);
  }
  renameModuleUrls(from, to);
  logQueue.flush(from);
  chartIdentities.rename(from, to);
  tableSelections.rename(from, to);
  moveLaneRecords(from, to, owner);
}

/**
 * A lane cell's objects stay in its Worker under the name they ran as, which its next run releases. A
 * TypeScript importer reads its shared values by the cell's name, so their module is made again.
 * @sideEffect Writes `laneNameByCell`, the lane's cells and the cell's module URL.
 */
function moveLaneRecords(from: string, to: string, owner: CellRun | undefined): void {
  const laneName = readLaneName(from);
  laneNameByCell.delete(from);
  for (const {cellsInWorker} of Object.values(lanes)) {
    moveWorkerMember(cellsInWorker, from, to, laneName);
  }
  if (owner !== undefined && checkIsNativeLanguage(owner.language)) {
    shareRenamedValues(to);
  }
}

/** @sideEffect Keeps a lane cell's Worker objects under `laneName` until its next run. */
function moveWorkerMember(cellsInWorker: Set<string>, from: string, to: string, laneName: string): void {
  if (cellsInWorker.delete(from)) {
    cellsInWorker.add(to);
    // Renamed back to the name its objects have, it needs no lane name of its own.
    if (laneName === to) {
      laneNameByCell.delete(to);
    } else {
      laneNameByCell.set(to, laneName);
    }
  }
}

/** @sideEffect Makes the module TypeScript importers read a lane cell's values by again, by its new name. */
function shareRenamedValues(cellName: string): void {
  const shared = exportsByCell.get(cellName);
  if (shared === undefined) {
    return;
  }
  const deferred = deferredByExports.get(shared);
  if (deferred !== undefined) {
    deferred.cellName = cellName;
  }
  const names = [...Object.keys(shared.values), ...Object.keys(shared.code)];
  revokeModuleUrl(moduleUrlByCell.get(cellName));
  moduleUrlByCell.set(cellName, createModuleUrl(computeSharedValuesModuleSource(cellName, names)));
}

/** @sideEffect Names a renamed cell's module URLs by its new name in error stacks. */
function renameModuleUrls(from: string, to: string): void {
  for (const [moduleUrl, cellName] of cellNameByModuleUrl) {
    if (cellName === from) {
      cellNameByModuleUrl.set(moduleUrl, to);
    }
  }
}

/**
 * A cell that now has the name a renamed cell's objects keep in their Worker would replace them, so
 * that renamed cell lets them go and runs again.
 * @sideEffect Drops the renamed cell's Worker objects and queues its rerun.
 */
function releaseTakenLaneNames(names: ReadonlySet<string>): void {
  for (const [cellName, laneName] of laneNameByCell) {
    if (laneName !== cellName && names.has(laneName)) {
      releaseLaneName(cellName);
      outcomeByCell.delete(cellName);
      exportsByCell.delete(cellName);
      queueRerun(cellName, 'change');
    }
  }
}

/** @sideEffect Drops a renamed lane cell's Worker objects kept under its earlier name. */
function releaseLaneName(cellName: string): void {
  const laneName = laneNameByCell.get(cellName);
  if (laneName === undefined) {
    return;
  }
  laneNameByCell.delete(cellName);
  for (const [language, {lane, cellsInWorker}] of Object.entries(lanes)) {
    if (cellsInWorker.delete(cellName)) {
      lane.dropCell(laneName, computeLaneModulePath(language as LaneLanguage, laneName));
    }
  }
}

function readLaneName(cellName: string): string {
  return laneNameByCell.get(cellName) ?? cellName;
}

/** @sideEffect Retains a cache until every admitted body that can still link through it has ended. */
function replaceCapturedExecution(captured: CapturedExecution | undefined): void {
  const previous = notebook.captured;
  if (previous !== undefined) {
    retireReplacedCapturedExecution(previous, captured);
  }
  notebook.captured = captured;
  if (captured !== undefined) {
    captured.lifetime.isCurrent = true;
    captured.lifetime.graph = captured.graph;
    settleCapturedLifetime(captured);
  }
}

/** @sideEffect Retires a replaced cache once no admitted batch uses it. */
function retireReplacedCapturedExecution(
  previous: CapturedExecution,
  captured: CapturedExecution | undefined
): void {
  if (previous.modules === captured?.modules) {
    return;
  }
  previous.lifetime.isCurrent = false;
  settleCapturedLifetime(previous);
}

/** @sideEffect Prunes the current cache or disposes a retired one after its last active batch. */
function settleCapturedLifetime(captured: CapturedExecution): void {
  if (captured.lifetime.active !== 0) {
    return;
  }
  if (captured.lifetime.isCurrent) {
    captured.modules.retain(captured.lifetime.graph);
    return;
  }
  captured.modules.dispose();
}

/** @sideEffect Replaces the manifest's complete incarnation map before any new body can run. */
function replaceCellGenerations(cells: readonly CellGeneration[]): void {
  generationByCell.clear();
  for (const cell of cells) {
    generationByCell.set(cell.name, cell.generation);
  }
}

/** @sideEffect Retires absent owners while preserving retained controls and table selections. */
function retirePreviousCells(names: ReadonlySet<string>): void {
  for (const cellName of new Set([...runByCell.keys(), ...keptControlsByCell.keys()])) {
    const owner = runByCell.get(cellName);
    if (!checkRetainsExecutionCell(names, cellName, owner)) {
      retireNativeCell(cellName, owner);
      dropCell(cellName);
      keptControlsByCell.delete(cellName);
      chartIdentities.forget(cellName);
      tableSelections.dropCells([cellName]);
    }
  }
  pruneViewThemes();
  tableSelections.keepOnly(names);
}

function checkRetainsExecutionCell(
  names: ReadonlySet<string>,
  name: string,
  owner: CellRun | undefined
): boolean {
  return names.has(name) && (owner === undefined || owner.execution.liveNames.has(name));
}

/** @sideEffect Admits one coalesced reactive cascade without waiting for other lanes. */
function rerunInvalidated(): void {
  const plan = planRerun(notebook.steps, new Map(invalidated), cellName => hiddenCells.has(cellName));
  invalidated.clear();
  const toRun = new Set([...plan.toRun].filter(cellName => !heldBack.has(cellName)));
  heldBack.clear();
  for (const cellName of plan.stale) {
    staleCells.add(cellName);
  }
  for (const cellName of toRun) {
    staleCells.delete(cellName);
  }
  void runSteps(
    readCurrentExecution(),
    notebook.steps.filter(step => toRun.has(step.name)),
    consumeRerunMode()
  ).catch(reportWorkFailure);
}

/** @sideEffect Consumes the Worker-loss recovery intent before the next cascade starts. */
function consumeRerunMode(): 'reactive' | 'recovery' {
  const mode = hasWorkerRecovery ? 'recovery' : 'reactive';
  hasWorkerRecovery = false;
  return mode;
}

/** @sideEffect Orders selected bodies across requests while retaining their original authority. */
function runSteps(
  execution: ExecutionAuthority,
  steps: readonly CellStep[],
  mode: ExecutionBatch['mode']
): Promise<void> {
  const eligible = steps.filter(checkCanExecuteStep).filter(step => execution.readyNames.has(step.name));
  const executing = readUncoveredSteps(execution, eligible, mode);
  if (executing.length === 0) {
    return Promise.resolve();
  }
  if (mode === 'source') {
    consumeCoveredQueuedSteps(execution, executing);
  }
  const batch = beginExecutionBatch(execution, executing, mode);
  return runScheduler.add(batch, executing).finally(() => finishExecutionBatch(batch));
}

/** An earlier queued reader cannot cover a cascade that needs a later input body. */
function readUncoveredSteps(
  execution: ExecutionAuthority,
  steps: readonly ExecutableStep[],
  mode: ExecutionBatch['mode']
): readonly ExecutableStep[] {
  const selectedNames = new Set<string>();
  return steps.filter(step => {
    if (
      step.cellImports?.some(name => selectedNames.has(name)) ||
      !checkHasCoveredStep(execution, step, mode)
    ) {
      selectedNames.add(step.name);
      return true;
    }
    return false;
  });
}

/** @sideEffect Holds admitted authorities until their selected bodies end. */
function beginExecutionBatch(
  execution: ExecutionAuthority,
  executing: readonly ExecutableStep[],
  mode: ExecutionBatch['mode']
): ExecutionBatch {
  const batch: ExecutionBatch = {execution, mode};
  activeBatches.add(batch);
  if (execution.captured !== undefined) {
    execution.captured.lifetime.active += 1;
  }
  if (execution === notebook.execution) {
    for (const step of executing) {
      pendingStarts.delete(step.name);
    }
  }
  return batch;
}

/** @sideEffect Releases a settled batch's cache and retired owners. */
function finishExecutionBatch(batch: ExecutionBatch): void {
  const {execution} = batch;
  activeBatches.delete(batch);
  if (execution.captured !== undefined) {
    execution.captured.lifetime.active -= 1;
    settleCapturedLifetime(execution.captured);
  }
  retirePreviousCells(computeRetainedExecutionNames());
}

/** @sideEffect Consumes queued auxiliary bodies covered by an explicit same-incarnation execution. */
function consumeCoveredQueuedSteps(execution: ExecutionAuthority, steps: readonly ExecutableStep[]): void {
  if (!runScheduler.findHasQueued(batch => batch.mode !== 'source')) {
    return;
  }
  const names = new Set(steps.map(step => step.name));
  runScheduler.prune(
    (batch, step) =>
      batch.mode !== 'source' &&
      names.has(step.name) &&
      batch.execution.generations.get(step.name) === execution.generations.get(step.name)
  );
}

function checkHasCoveredStep(
  execution: ExecutionAuthority,
  step: ExecutableStep,
  mode: ExecutionBatch['mode']
): boolean {
  if (mode === 'source') {
    return false;
  }
  if (mode === 'recovery') {
    return false;
  }
  return checkHasAuxiliaryCoverage(execution, step, mode);
}

function checkHasAuxiliaryCoverage(
  execution: ExecutionAuthority,
  step: ExecutableStep,
  mode: ExecutionBatch['mode']
): boolean {
  const matches = (batch: ExecutionBatch, pending: ExecutableStep): boolean =>
    checkIsScheduledBody(execution, step, batch, pending);
  if (mode === 'remount') {
    return runScheduler.findHasQueued(
      (batch, pending) => batch.mode === 'remount' && matches(batch, pending)
    );
  }
  return mode === 'start' ? runScheduler.has(matches) : runScheduler.findHasQueued(matches);
}

function checkIsScheduledBody(
  execution: ExecutionAuthority,
  step: ExecutableStep,
  batch: ExecutionBatch,
  pending: ExecutableStep
): boolean {
  return batch.execution === execution && pending.name === step.name;
}

function checkHasExecutionConflict(
  batch: ExecutionBatch,
  step: ExecutableStep,
  earlier: ExecutionBatch,
  earlierStep: ExecutableStep
): boolean {
  const transition = readPackageTransition(step);
  return (
    checkHasNativeLaneConflict(batch, step, earlier, earlierStep) ||
    (transition !== undefined &&
      transition.readExecutionKey(batch.execution) !== transition.readCurrentKey() &&
      transition.readReaders(earlier.execution).has(earlierStep.name))
  );
}

function readPackageTransition(cell: RunCell | CellRun): LaneLanguageInfo<LaneLanguage>['packageTransition'] {
  return readLaneInfo(cell)?.packageTransition;
}

/** A native loop can occupy its Worker indefinitely, so same-batch bodies keep their order. */
function checkHasNativeLaneConflict(
  batch: ExecutionBatch,
  step: ExecutableStep,
  earlier: ExecutionBatch,
  earlierStep: ExecutableStep
): boolean {
  return (
    batch === earlier &&
    'language' in step &&
    'language' in earlierStep &&
    step.language === earlierStep.language
  );
}

function checkCanExecuteStep(step: CellStep): step is ExecutableStep {
  return !('kind' in step) && !notebook.blockedCells.has(step.name);
}

/** @sideEffect Runs a still-owned body or records its unsuccessful input without changing another owner. */
async function runStep(batch: ExecutionBatch, step: ExecutableStep): Promise<StepOutcome> {
  const {execution} = batch;
  if (!checkCanStartScheduledStep(batch, step)) {
    return 'skipped';
  }
  const blockedBy = findUnavailableInput(execution, step);
  if (blockedBy !== undefined) {
    return skipCellStep(execution, step, blockedBy);
  }
  chartIdentities.start(step.name, batch.mode === 'reactive' ? 'reactive' : 'other');
  prepareScheduledBody(execution, step);
  runningSteps.add(step.name);
  try {
    const outcome = await runCell(execution, step);
    recordStepOutcome(execution, step, outcome);
    return outcome;
  } finally {
    runningSteps.delete(step.name);
  }
}

function findUnavailableInput(execution: ExecutionAuthority, step: ExecutableStep): string | undefined {
  return step.cellImports?.find(
    name => !execution.readyNames.has(name) || outcomeByCell.get(name) !== 'finished'
  );
}

function checkCanStartScheduledStep(batch: ExecutionBatch, step: ExecutableStep): boolean {
  return batch.execution.readyNames.has(step.name) && (batch.mode !== 'remount' || !stoppedSteps.has(step));
}

/** @sideEffect Applies the admitted package snapshot and consumes current invalidations. */
function prepareScheduledBody(execution: ExecutionAuthority, step: ExecutableStep): void {
  const transition = readPackageTransition(step);
  if (transition !== undefined) {
    transition.replace(transition.readExecutionKey(execution));
  }
  if (execution === notebook.execution) {
    consumeCellInvalidation(step.name);
  }
  stoppedSteps.delete(step);
}

/** @sideEffect Records a live body's outcome for its dependent bodies. */
function recordStepOutcome(execution: ExecutionAuthority, step: ExecutableStep, outcome: StepOutcome): void {
  if (execution.liveNames.has(step.name)) {
    outcomeByCell.set(step.name, outcome);
  }
}

/** @sideEffect Publishes a skipped dependent only while its original owner is still runnable. */
function skipScheduledStep(batch: ExecutionBatch, step: ExecutableStep, blockedBy: string): void {
  if (batch.execution.readyNames.has(step.name)) {
    skipCellStep(batch.execution, step, blockedBy);
  }
}

/** @sideEffect Retires an unsuccessful body while preserving its controls for a later valid run. */
function skipCellStep(execution: ExecutionAuthority, step: ExecutableStep, blockedBy: string): StepOutcome {
  retireNativeCell(step.name, runByCell.get(step.name));
  dropCell(step.name);
  restoreCellControls(step);
  outcomeByCell.set(step.name, 'skipped');
  postToHost({type: 'cell-skipped', runId: execution.runId, name: step.name, blockedBy});
  return 'skipped';
}

function readLanguage(step: ExecutableStep): CellLanguage {
  return 'language' in step ? step.language : 'typescript';
}

/**
 * The cell's last run stops first, so none of its effects outlive it. A view cell's frame is written
 * before its code runs, which renders into it.
 * @sideEffect Mounts the cell's view, evaluates the cell, and posts its result.
 */
async function runCell(execution: ExecutionAuthority, step: ExecutableStep): Promise<StepOutcome> {
  beginCellStep(execution, step);
  if ('source' in step) {
    return runLaneCell(execution, step);
  }
  const startedAt = performance.now();
  const mount = await mountSharedCellView(execution, step);
  if (!execution.liveNames.has(step.name)) {
    return 'skipped';
  }
  if (mount.kind === 'failed') {
    return failCellMount(execution, step, mount.error, startedAt);
  }
  return evaluateCell(execution, step, mount.view, startedAt);
}

/**
 * A TypeScript cell's deferred imports cross before its view mounts, so a value too large to share
 * fails the cell as a mount would.
 * @sideEffect Shares the cell's deferred imports, then mounts its view.
 */
async function mountSharedCellView(
  execution: ExecutionAuthority,
  step: TypeScriptStep
): ReturnType<typeof mountCellView> {
  try {
    await shareImportedValues(step, 'typescript');
  } catch (error) {
    return {kind: 'failed', error};
  }
  return mountCellView(execution, step);
}

async function failCellMount(
  execution: ExecutionAuthority,
  step: TypeScriptStep,
  cause: unknown,
  startedAt: number
): Promise<StepOutcome> {
  const durationMs = performance.now() - startedAt;
  const error = await explainMissingNameError(execution, step.name, describeError(cause));
  if (!checkHasExecutionGeneration(execution, step.name)) {
    return 'skipped';
  }
  runByCell.delete(step.name);
  postToHost({
    type: 'cell-failed',
    runId: execution.runId,
    name: step.name,
    durationMs,
    error,
    ...readFailureMetadata(cause)
  });
  return 'failed';
}

/** @sideEffect Retires the previous run, announces the step, and restores its controls. */
function beginCellStep(execution: ExecutionAuthority, step: ExecutableStep): void {
  const {name} = step;
  const previous = runByCell.get(name);
  if (previous?.language !== readLanguage(step)) {
    retireNativeCell(name, previous);
  }
  postToHost({type: 'cell-started', runId: execution.runId, name});
  stopCellRun(name);
  restoreCellControls(step);
}

/**
 * A Python or R cell imports only cells of the run, so an import of any other fails in its language's
 * own words.
 */
async function computeStep(
  cell: RunCell,
  names: ReadonlySet<string>,
  captured: CapturedExecution | undefined
): Promise<CellStep> {
  if ('kind' in cell) {
    return {...cell, cellImports: NO_CELL_NAMES};
  }
  if (captured !== undefined) {
    return computeCapturedStep(cell, captured);
  }
  if ('source' in cell) {
    const cellImports = await LANE_LANGUAGES[cell.language].listCellImports(cell.source);
    return {...cell, cellImports: cellImports.filter(name => names.has(name))};
  }
  return {...cell, cellImports: listCellImports(cell.javascript)};
}

function computeCapturedStep(cell: RunCell, captured: CapturedExecution): CellStep {
  const cellImports = captured.graph.inputsByCell.get(cell.name);
  if (cellImports === undefined) {
    throw new Error(`Captured cell ${cell.name} has no execution dependency metadata.`);
  }
  const context = captured.graph.contextByCell.get(cell.name);
  if (context === undefined) {
    throw new Error(`Captured cell ${cell.name} has no owning notebook.`);
  }
  return {...cell, cellImports, captured, context};
}

/** Captures owner resolution and verifies the source witness before any dependency body starts. */
async function prepareCapturedExecution(pending: PendingRun): Promise<CapturedExecution | undefined> {
  if (pending.dependencies === undefined) {
    return undefined;
  }
  const key = JSON.stringify([pending.dependencies, pending.moduleUrlByPackage]);
  const graph = prepareCapturedGraph(pending.cells, pending.dependencies, pending.moduleUrlByPackage);
  const retained = notebook.captured;
  if (retained !== undefined && retained.key === key) {
    return {
      key,
      graph,
      modules: retained.modules,
      importsByModule: await readRetainedCapturedImports(graph, retained),
      roots: new Set(graph.rootNames),
      lifetime: retained.lifetime
    };
  }
  const importsByModule = await readCapturedSourceImports(graph);
  return {
    key,
    graph,
    modules: createCapturedModuleCache(graph, importsByModule),
    importsByModule,
    roots: new Set(graph.rootNames),
    lifetime: {active: 0, isCurrent: false, graph}
  };
}

function createCapturedModuleCache(
  graph: CapturedGraph,
  importsByModule: ReadonlyMap<string, readonly TypeScriptImport[]>
): CapturedModules {
  return createCapturedModules(graph, moduleUrlByCell, importsByModule, {
    create: (source, module) => {
      const url = createModuleUrl(source);
      cellNameByModuleUrl.set(url, graph.labelByCell.get(module) ?? module);
      return url;
    },
    revoke: revokeModuleUrl
  });
}

/** Identical captured source keeps its checked syntax. Roots still verify their new bodies. */
async function readRetainedCapturedImports(
  graph: CapturedGraph,
  previous: CapturedExecution
): Promise<ReadonlyMap<string, readonly TypeScriptImport[]>> {
  const parsed = await readCapturedRootImports(graph);
  for (const [name, imports] of previous.importsByModule) {
    if (graph.modules.has(name)) {
      parsed.set(name, imports);
    }
  }
  return parsed;
}

async function readCapturedSourceImports(
  graph: CapturedGraph
): Promise<ReadonlyMap<string, readonly TypeScriptImport[]>> {
  const parsed = await readCapturedRootImports(graph);
  await checkCapturedNativeImports(graph);
  for (const module of graph.modules.values()) {
    parsed.set(
      module.specifier,
      readCapturedModuleImports(module.specifier, module.javascript, module.imports)
    );
  }
  return parsed;
}

/** Each imported Python or R cell's imports are the ones its own source names. */
async function checkCapturedNativeImports(graph: CapturedGraph): Promise<void> {
  for (const entry of graph.dependencies.notebooks.flatMap(notebook => notebook.cells)) {
    if ('source' in entry) {
      checkCapturedImportNames(
        entry.module,
        entry.imports,
        await listNativeImports(entry.source, entry.language)
      );
    }
  }
}

async function readCapturedRootImports(
  graph: CapturedGraph
): Promise<Map<string, readonly TypeScriptImport[]>> {
  const parsed = new Map<string, readonly TypeScriptImport[]>();
  for (const cell of graph.rootCells) {
    const expected = graph.dependencies.importsByCell[cell.name];
    if (expected === undefined) {
      throw new Error(`Captured root ${cell.name} has no import metadata.`);
    }
    const imports = await readCapturedCellImports(cell, expected);
    if (imports !== undefined) {
      parsed.set(cell.name, imports);
    }
  }
  return parsed;
}

/** Validates a root's declared imports against the body it can actually execute. */
async function readCapturedCellImports(
  cell: RunCell,
  expected: readonly string[]
): Promise<readonly TypeScriptImport[] | undefined> {
  if ('kind' in cell) {
    if (expected.length > 0) {
      throw new Error(`Held cell ${cell.name} cannot declare executable imports.`);
    }
    return undefined;
  }
  if ('source' in cell) {
    checkCapturedImportNames(cell.name, expected, await listNativeImports(cell.source, cell.language));
    return undefined;
  }
  return readCapturedModuleImports(cell.name, cell.javascript, expected);
}

function readCapturedModuleImports(
  name: string,
  javascript: string,
  expected: readonly string[]
): readonly TypeScriptImport[] {
  const parsed = listTypeScriptImports(javascript);
  if (parsed === undefined) {
    throw new Error(`Captured module ${name} has unreadable compiled JavaScript.`);
  }
  if (
    parsed.length !== expected.length ||
    parsed.some((entry, index) => entry.specifier !== expected[index])
  ) {
    throw new Error(`Captured module ${name}'s import metadata does not match its compiled JavaScript.`);
  }
  return parsed;
}

function checkCapturedImportNames(
  name: string,
  expected: readonly string[],
  actual: readonly string[]
): void {
  if (actual.length !== expected.length || actual.some((specifier, index) => specifier !== expected[index])) {
    throw new Error(`Captured module ${name}'s import metadata does not match its source.`);
  }
}

/** @sideEffect Reports a refused graph without replacing the last admitted manifest or running bodies. */
function reportCapturedAdmissionFailure(pending: PendingRun, error: unknown): void {
  const message = describeError(error);
  for (const cell of pending.cells) {
    postToHost({
      type: 'cell-failed',
      runId: pending.runId,
      name: cell.name,
      durationMs: 0,
      error: message
    });
  }
  postToHost({type: 'run-finished', runId: pending.runId});
}

/**
 * A Python or R cell reads the cells it imports under its own tracker, so a signal it reads, such as a
 * slider's, runs it again when it changes, as a TypeScript cell's top-level read does. Its shared
 * values then become a module that other cells import like any other cell's.
 * @sideEffect Runs the cell in its lane, replaces its module, and posts its result.
 */
async function runLaneCell(execution: ExecutionAuthority, step: LaneStep): Promise<StepOutcome> {
  const {name, language} = step;
  const runId = execution.runId;
  const startedAt = performance.now();
  // A run makes the cell's objects again, so those it kept under an earlier name go first.
  releaseLaneName(name);
  const generation = readExecutionGeneration(execution, name);
  const cellRun = createCellRun(
    name,
    undefined,
    change => invalidateCell(readCurrentName(name, generation), change),
    language,
    undefined,
    execution
  );
  runByCell.set(name, cellRun);
  const result = await readInputsAndRun(step, cellRun);
  if (!checkIsCurrentNativeRun(name, cellRun)) {
    return 'skipped';
  }
  const durationMs = performance.now() - startedAt;
  try {
    return finishLaneCell(runId, step, cellRun, result, durationMs);
  } catch (error) {
    retireNativeCell(name, cellRun);
    cellRun.stopEffects();
    removeModuleUrl(name);
    const message = await explainMissingNameError(execution, name, describeLaneError(error));
    if (!checkHasExecutionGeneration(execution, name)) {
      return 'skipped';
    }
    // A failed body's controls stay, so a reader can move one back and run the cell again.
    postToHost({
      type: 'cell-failed',
      runId,
      name,
      durationMs,
      error: message,
      ...readLaneFailureMetadata(result, error),
      ...cellRun.controls.describeKept()
    });
    return 'failed';
  }
}

function checkIsCurrentNativeRun(cellName: string, owner: CellRun): boolean {
  return runByCell.get(cellName) === owner && !owner.readIsAbandoned();
}

/** @sideEffect Accepts native declarations, validates the result, and publishes its owned module. */
function finishLaneCell(
  runId: number,
  step: LaneStep,
  cellRun: CellRun,
  result: LaneResult,
  durationMs: number
): StepOutcome {
  const {name, language} = step;
  const info = LANE_LANGUAGES[language];
  if (result.kind === 'finished' && !tableSelections.checkIsCurrent(name, cellRun.nativeTablePicks)) {
    queueRerun(name, 'change');
    return 'skipped';
  }
  acceptNativeOutcome(step, cellRun, result, info);
  publishLaneCell(runId, step, cellRun, result, durationMs);
  return 'finished';
}

/** @sideEffect Publishes one validated native result with its owned display and module. */
function publishLaneCell(
  runId: number,
  step: LaneStep,
  cellRun: CellRun,
  result: FinishedLaneResult,
  durationMs: number
): void {
  const {name, language} = step;
  const info = LANE_LANGUAGES[language];
  const sharedNames = Object.keys(result.exports);
  const previews = takeDeferredPreviews(result);
  freezeCellExports(result.exports);
  const exports = describeNativeExports(
    info.name,
    {...result, exports: {...result.exports, ...previews}},
    sharedNames
  );
  const controlState = describeNativeControlState(cellRun, result);
  const table = prepareNativeTable(result.table, result.chart?.data);
  const figure =
    result.chart === undefined ? computeNativeFigure(result.display, controlState.controls) : result.display;
  const display = computeNativeDisplay(figure, table);
  const finished = computeFinished(
    {
      runId,
      name,
      exports,
      controls: controlState.controls,
      rShares: computeLaneShareReport(info, step, result.rShares)
    },
    display,
    controlState.controlState
  );
  checkIsReadable(finished);
  if (table !== undefined) {
    admitNativeTable(name, cellRun, table.data, table.selection);
  }
  cellRun.nativeDisplay = readNativeFigure(display);
  cellRun.markFinished();
  replaceModuleUrl(name, createModuleUrl(computeSharedValuesModuleSource(name, sharedNames)));
  recordLaneExports(name, language, result, sharedNames, previews);
  lanes[language].cellsInWorker.add(name);
  postToHost({...finished, durationMs});
  watchNativeValues(name, cellRun, result.valueControls);
}

/** @sideEffect Records a finished lane cell's exports, and which of them wait to be shared. */
function recordLaneExports(
  cellName: string,
  language: LaneLanguage,
  result: FinishedLaneResult,
  order: readonly string[],
  previews: Readonly<Record<string, unknown>>
): void {
  const shared: SharedExports = {language, values: result.exports, code: result.code};
  exportsByCell.set(cellName, shared);
  const pending = new Set(Object.keys(previews));
  if (pending.size === 0) {
    return;
  }
  deferredByExports.set(shared, {
    cellName,
    language,
    order,
    previews,
    values: result.exports as Record<string, unknown>,
    code: result.code as Record<string, string>,
    pending,
    tail: Promise.resolve()
  });
}

/** Column names survive preview truncation for completion. */
function describeNativeExports(
  languageName: string,
  result: Pick<FinishedLaneResult, 'exports' | 'code'>,
  sharedNames: readonly string[]
): Extract<RuntimeMessage, {readonly type: 'cell-finished'}>['exports'] {
  return [
    ...sharedNames.map(exportName => {
      const value = result.exports[exportName];
      const columns = Array.isArray(value) ? readTableColumns(value) : undefined;
      const preview = describeExport(exportName, value);
      return columns === undefined ? preview : {...preview, columns: columns.map(column => column.name)};
    }),
    ...Object.entries(result.code).map(([exportName, type]) => ({
      name: exportName,
      preview: `${languageName} ${type}`
    }))
  ].slice(0, MAX_EXPORTS);
}

function computeLaneShareReport(
  info: Pick<LaneLanguageInfo<LaneLanguage>, 'readShareReport'>,
  step: LaneStep,
  shares: FinishedLaneResult['rShares']
): RShareReport | undefined {
  return info.readShareReport?.(step, shares);
}

/**
 * A playing clock moves without the host, so its native cell runs again on each move it shows.
 * @sideEffect Starts an effect per control, and queues the cell's reruns.
 */
function watchNativeValues(
  cellName: string,
  cellRun: CellRun,
  valueControls: readonly NativeValueControl[] | undefined
): void {
  if (valueControls === undefined || valueControls.length === 0) {
    return;
  }
  cellRun.watchControls((controlId, value) => {
    postToHost({type: 'control-changed', name: cellName, controlId, value}, cellRun.generation);
  });
  cellRun.followNativeValues(() => {
    const name = readCurrentName(cellName, cellRun.generation);
    keptControlsByCell.set(name, cellRun.controls.keep());
    queueRerun(name, tickWindow.isOpen ? 'tick' : 'change');
  });
}

/**
 * What a native cell's controls show, in call order, and where each stood as its body read it. A value
 * control is the one the runtime made again, from the start the body read.
 */
function describeNativeControlState(cellRun: CellRun, result: FinishedLaneResult) {
  const fileState = describeNativeFileState(cellRun, result.fileControls);
  const valueControls = (result.valueControls ?? []).flatMap(
    control => cellRun.controls.read(control.id) ?? []
  );
  const shownIds = new Set(valueControls.map(control => control.id));
  const valueState = cellRun.controls.keep().filter(snapshot => shownIds.has(snapshot.id));
  const byId = (first: {readonly id: number}, second: {readonly id: number}) => first.id - second.id;
  return {
    controls: [...fileState.controls, ...valueControls].toSorted(byId),
    controlState: [...fileState.controlState, ...valueState].toSorted(byId)
  };
}

/** @sideEffect Admits native file declarations before validating the body's termination. */
function acceptNativeOutcome(
  step: LaneStep,
  owner: CellRun,
  result: LaneResult,
  info: Pick<LaneLanguageInfo<LaneLanguage>, 'name' | 'describeOutOfMemory'>
): asserts result is FinishedLaneResult {
  if (result.fileControls !== undefined) {
    owner.controls.acceptNative(
      result.fileControls,
      result.valueControls,
      readNativeChartBindingId(step, result),
      (call, placer) => {
        admitNativeChart(step.name, owner, result, call, placer);
      }
    );
  }
  if (result.kind === 'failed') {
    throw new Error(info.describeOutOfMemory(result.error));
  }
  if (result.fileControls === undefined) {
    throw new Error(`${info.name} finished without reporting its native file declarations.`);
  }
}

/** @sideEffect Keeps a native pick's identity through reader-driven body reruns and zoom redraws. */
function readNativeChartBindingId(step: LaneStep, result: LaneResult): string | undefined {
  const chart = result.valueControls?.find(control => control.kind === 'chartPick');
  if (chart === undefined || 'source' in chart) {
    return undefined;
  }
  return readChartBindingId(
    step.name,
    step.source,
    readChartPickOptions({pick: chart.options.pick, label: chart.options.label}),
    'every-run'
  );
}

function computeNativeFigure(
  figure: FigureValue | undefined,
  controls: readonly ControlDescriptor[]
): FigureValue | undefined {
  const control = controls.find(control => control.kind === 'chartPick');
  if (figure === undefined || control?.kind !== 'chartPick') {
    return figure;
  }
  return {
    ...figure,
    pick: {
      controlId: control.id,
      bindingId: control.bindingId,
      channels: control.axes.map(axis => axis.channel),
      axes: control.axes
    }
  };
}

/**
 * A reactive rerun that draws the same figure from the same rows keeps the chart's binding, as a
 * TypeScript chart does, so a key or click the reader makes while their own pick reruns the cell reaches
 * the chart still drawn.
 * @sideEffect Registers the current native body's chart and releases it with that body.
 */
function admitNativeChart(
  cellName: string,
  owner: CellRun,
  result: LaneResult,
  call: Extract<NativeValueControl, {readonly kind: 'chartPick'}>,
  placer: ControlPlacer
): void {
  const chart = result.chart;
  if (chart === undefined || chart.call !== call) {
    throw new Error('The native chart call has no current validated figure source.');
  }
  const binding = createChartPick({
    placer,
    bindingId: readChartBindingId(
      cellName,
      writeChartText([chart.display, chart.table.rows, call.source]),
      call.options,
      'reactive-reruns'
    ),
    source: chart.source,
    options: call.options,
    readIsCurrent: () => owner.readHasFinished() && !owner.readIsAbandoned()
  });
  if (result.kind === 'failed') {
    binding.dispose();
    return;
  }
  owner.scope.addDisposer(binding.dispose);
  result.display = {...chart.display, pick: binding.displayPick};
}

/** @sideEffect Gives the display and pageable backing the same runtime-owned table identity. */
function prepareNativeTable(table: NativeTable | undefined, captured: TableData | undefined) {
  if (table === undefined) {
    return undefined;
  }
  const data = captured ?? computeTableData(table.rows).data;
  return {data, display: computeTableDisplay(data, table.selection), selection: table.selection};
}

/** A chart's plotted rows back its figure, which still shows, with their first page as its data. */
function computeNativeDisplay(
  figure: FigureValue | undefined,
  table: ReturnType<typeof prepareNativeTable>
): DisplayValue | undefined {
  if (table === undefined) {
    return figure;
  }
  if (figure === undefined) {
    return table.display;
  }
  const {columns, rows, rowCount, tableId} = table.display;
  const data = {columns, rows, rowCount, tableId};
  if (figure.pick?.channels.some(channel => channel === 'point' || channel === 'points')) {
    return {...figure, data: {...data, pagePoints: rows.map((_row, index) => ({series: 0, index}))}};
  }
  return {...figure, data};
}

function readNativeFigure(display: DisplayValue | undefined): FigureValue | undefined {
  return display?.kind === 'table' ? undefined : display;
}

/** @sideEffect Binds an accepted native table to its run's queries and reader picks. */
function admitNativeTable(
  cellName: string,
  owner: CellRun,
  data: TableData,
  selection: TableSelection | undefined
): void {
  let dispose: (() => void) | undefined;
  if (selection !== undefined) {
    const binding = withTableSelectionGeneration(owner.generation, () =>
      tableSelections.bindNative(cellName, data, selection)
    );
    owner.scope.addDisposer(binding.dispose);
    dispose = binding.dispose;
  }
  owner.nativeTable = {data, dispose};
}

/** @sideEffect Retires both native query backing and its selection binding. */
function releaseNativeTable(owner: CellRun): void {
  const table = owner.nativeTable;
  owner.nativeTable = undefined;
  table?.dispose?.();
}

/** Keeps the acknowledgement tied to the files the native body actually received, not a later move. */
function describeNativeFileState(cellRun: CellRun, files: readonly NativeFileControl[]) {
  const controls = files.map(({exportName, label, ...descriptor}) => ({
    ...descriptor,
    label: label ?? exportName
  }));
  const controlState: ControlSnapshot[] = files.map(file => {
    const start = cellRun.nativeFileStarts.find(
      snapshot =>
        typeof snapshot.value === 'object' && 'files' in snapshot.value && snapshot.value.key === file.key
    );
    const value = start?.value ?? {files: [], key: file.key, revision: file.revision};
    return {kind: 'file', id: file.id, label: file.label, exportName: file.exportName, value};
  });
  return {controls, controlState};
}

/** An empty chooser anywhere in the actual dependency graph keeps the PoC's waiting presentation. */
function readWaitingFile(cellName: string): string | undefined {
  const steps = indexNotebookSteps(notebook.steps);
  const pending = [cellName];
  const seen = new Set<string>();
  for (const name of pending) {
    if (seen.has(name)) {
      continue;
    }
    seen.add(name);
    if (checkHasEmptyFileControl(name)) {
      return name;
    }
    appendCellImports(pending, steps.get(name));
  }
  return undefined;
}

function checkHasEmptyFileControl(cellName: string): boolean {
  const owner = runByCell.get(cellName);
  const controls = owner === undefined ? keptControlsByCell.get(cellName) : owner.controls.keep();
  if (controls === undefined) {
    return false;
  }
  return controls.some(
    control => control.kind === 'file' && checkIsFileChoice(control.value) && control.value.files.length === 0
  );
}

function indexNotebookSteps(cells: readonly CellStep[]): ReadonlyMap<string, CellStep> {
  const steps = new Map<string, CellStep>();
  for (const step of cells) {
    steps.set(step.name, step);
  }
  return steps;
}

/** @sideEffect Extends a traversal frontier with the dependency edges declared by a live step. */
function appendCellImports(pending: string[], step: CellStep | undefined): void {
  if (step?.cellImports === undefined) {
    return;
  }
  pending.push(...step.cellImports);
}

/** @sideEffect Claims a graph name once before resolving it against the current manifest. */
function readUnseenDependency(
  name: string,
  steps: ReadonlyMap<string, CellStep>,
  seen: Set<string>
): ExecutableStep | undefined {
  if (seen.has(name)) {
    return undefined;
  }
  seen.add(name);
  const step = steps.get(name);
  if (step === undefined || 'kind' in step) {
    return undefined;
  }
  return step;
}

/**
 * The cell's inputs are read before its language runs, as its body, so a signal one throws from fails
 * the cell rather than the run.
 * @sideEffect Tracks the cell's reads, and runs it in its lane.
 */
async function readInputsAndRun(step: LaneStep, cellRun: CellRun): Promise<LaneResult> {
  const info = LANE_LANGUAGES[step.language];
  const {lane, cellsInWorker} = lanes[step.language];
  try {
    await shareImportedValues(step, step.language);
    const modules = await readNativeModuleExports(step);
    const paths = await Promise.all(
      (step.cellImports ?? []).map(
        async cellName => [cellName, await computeInputPath(step, cellName)] as const
      )
    );
    assertCurrentNativeRun(step.name, cellRun);
    cellRun.beginBody();
    const imported = paths.flatMap(([cellName, path]) => {
      const shared = exportsByCell.get(cellName);
      return shared === undefined ? [] : [{cellName, path, shared}];
    });
    const inputs = readProducedInputs(
      readLaneInputs(
        {...modules, ...Object.fromEntries(imported.map(({path, shared}) => [path, shared]))},
        info
      ),
      imported,
      step.language
    );
    cellRun.nativeTablePicks = tableSelections.capture(step.name);
    cellRun.endBody();
    cellRun.nativeFileStarts = cellRun.controls.nativeStarts();
    const files = prepareReaderFileInputs(inputs, cellRun.nativeFileStarts, step.language);
    const notebookFiles = await readLaneNotebookFiles(step, cellRun.execution);
    assertCurrentNativeRun(step.name, cellRun);
    return await lane.run(
      {
        cellName: step.name,
        modulePath: computeLaneModulePath(step.language, step.name),
        generation: cellRun.generation,
        source: step.source,
        inputs,
        livePaths: [...cellsInWorker].map(name => computeLaneModulePath(step.language, readLaneName(name))),
        languageInput: readLaneRequestInput(step.language, step, imported, inputs, cellRun.execution),
        pins: readLanePins(step.language, step),
        packageStore: info.readPackageStore?.(cellRun.execution),
        fileControls: files.controls,
        // Every kept control, files too, so a label's nth use counts as the runtime's replay counts it.
        valueStarts: cellRun.nativeFileStarts,
        inputFileReferences: files.inputReferences,
        fileReferences: files.references,
        fileOccurrences: files.occurrences,
        tablePicks: cellRun.nativeTablePicks,
        notebookFiles
      },
      loading => {
        if (checkIsCurrentNativeRun(step.name, cellRun)) {
          postToHost({
            type: 'cell-loading',
            runId: cellRun.execution.runId,
            name: step.name,
            loading
          });
        }
      }
    );
  } catch (error) {
    cellRun.endBody();
    return {kind: 'failed', error: describeError(error)};
  }
}

function assertCurrentNativeRun(cellName: string, cellRun: CellRun): void {
  if (!checkIsCurrentNativeRun(cellName, cellRun)) {
    throw new Error(`cell:${cellName}'s run was retired before its native body could start.`);
  }
}

/** @sideEffect Evaluates captured non-notebook imports through the run's shared module cache. */
async function readNativeModuleExports(step: LaneStep): Promise<Readonly<Record<string, SharedExports>>> {
  const shared: Record<string, SharedExports> = Object.create(null);
  if (step.captured === undefined) {
    return shared;
  }
  const {graph, modules} = step.captured;
  for (const specifier of await listNativeImports(step.source, step.language)) {
    const target = step.context.moduleByImport.get(specifier);
    if (!checkIsCapturedValueModule(graph, target)) {
      continue;
    }
    const url = modules.readModuleUrl(target);
    // Captured modules receive blob URLs only when this run loads them.
    const values: Readonly<Record<string, unknown>> = await import(/* @vite-ignore */ url);
    shared[await LANE_LANGUAGES[step.language].computeNotebookPath(specifier, step.source)] = {
      language: 'typescript',
      values,
      code: {}
    };
  }
  return shared;
}

function checkIsCapturedValueModule(graph: CapturedGraph, target: string | undefined): target is string {
  return target !== undefined && graph.modules.has(target) && !graph.contextByModule.has(target);
}

/**
 * The folder a native cell runs in and the files it can read. An imported notebook admits built-ins
 * without inheriting the root notebook's private files or overrides.
 * @sideEffect Asks the host for each named file not yet loaded.
 */
async function readLaneNotebookFiles(
  step: LaneStep,
  execution: ExecutionAuthority
): Promise<LaneNotebookFiles> {
  const specifier = step.captured?.graph.ownerByCell.get(step.name);
  if (specifier === undefined) {
    return {folder: NOTEBOOK_FOLDER, ...(await execution.files.readNamed(step.source, 'notebook'))};
  }
  const address = specifier.replace(SPECIFIER_SCHEME_END, '/');
  return {
    folder: `${IMPORTED_NOTEBOOKS_FOLDER}/${address}`,
    ...(await execution.files.readNamed(step.source, 'builtin'))
  };
}

/**
 * The path a lane's cell reads `cellName` at: `cell.<name>` for a cell of its own notebook, or the
 * imported notebook's path, such as `typerion.lab.fits`, for that notebook's exports cell.
 */
async function computeInputPath(step: LaneStep, cellName: string): Promise<string> {
  const info = LANE_LANGUAGES[step.language];
  const spelled = step.captured?.graph.importByInput.get(step.name)?.get(cellName);
  if (spelled === undefined) {
    return info.computeModulePath(cellName);
  }
  if (spelled.startsWith(CELL_IMPORT_PREFIX)) {
    return info.computeModulePath(spelled.slice(CELL_IMPORT_PREFIX.length));
  }
  return info.computeNotebookPath(spelled, step.source);
}

/** Lua's quoted `require` path keeps characters that Python identifiers cannot contain. */
async function computeLuaNotebookInputPath(specifier: string, source: string): Promise<string> {
  const imported = (await listLuaNotebookImports(source)).find(entry => entry.specifier === specifier);
  if (imported === undefined) {
    throw new Error(`Lua notebook import ${specifier} is no longer in the cell's source.`);
  }
  return imported.path;
}

/**
 * Where a lane's cell runs: `cell.<name>`, or, for an imported notebook's cell, a private module named
 * by its notebook's snapshot. Every other character is spelled out by its code, `_` included, so no two
 * cells share a module, and no root cell's name, which starts with a letter, can reach one.
 */
function computeLaneModulePath(language: LaneLanguage, cellName: string): string {
  const info = LANE_LANGUAGES[language];
  if (!cellName.startsWith(OWNED_CELL_PREFIX)) {
    return info.computeModulePath(cellName);
  }
  const owned = cellName
    .slice(OWNED_CELL_PREFIX.length)
    .replaceAll(/[^a-z0-9]/g, character => `_${character.codePointAt(0)?.toString(16)}_`);
  return info.computeModulePath(`_owned_${owned}`);
}

/**
 * Each input, with the module its producer ran as when it's in the lane's own language, so the lane
 * reads that cell's own objects even where its importer reads it at another path.
 */
function readProducedInputs(
  inputs: Readonly<Record<string, LaneInput>>,
  imported: readonly {readonly cellName: string; readonly path: string}[],
  language: LaneLanguage
): Readonly<Record<string, LaneInput>> {
  const produced: Record<string, LaneInput> = {...inputs};
  for (const {cellName, path} of imported) {
    const input = inputs[path];
    if (input?.language === language) {
      produced[path] = {...input, modulePath: computeLaneModulePath(language, readLaneName(cellName))};
    }
  }
  return produced;
}

/**
 * A namespace can transfer file identity only through the current request's actual R inputs, which
 * `rInputs` names by cell.
 */
function computeRInputOrigins(rInputs: readonly string[], execution: ExecutionAuthority): readonly string[] {
  if (rInputs.length === 0) {
    return NO_R_INPUT_ORIGINS;
  }
  return readRDependencyOrigins([...rInputs], execution);
}

/** @sideEffect Extends the admitted root queue while collecting each reachable R origin once. */
function readRDependencyOrigins(pending: string[], execution: ExecutionAuthority): readonly string[] {
  const steps = indexNotebookSteps(execution.steps);
  const seen = new Set<string>();
  const origins: string[] = [];
  for (const name of pending) {
    const dependency = readUnseenDependency(name, steps, seen);
    if (dependency === undefined) {
      continue;
    }
    if (readLanguage(dependency) === 'r') {
      origins.push(computeLaneModulePath('r', readLaneName(name)));
    }
    appendCellImports(pending, dependency);
  }
  return origins;
}

/**
 * The packages a run installed for the lock to pin, and then what each needs, in a message of its own
 * that a page from an earlier build can drop and still pin them.
 * @sideEffect Posts to the host.
 */
function postInstalledPackages(
  name: string,
  generation: number,
  ecosystem: PackageEcosystem,
  installed: LanePackages
): void {
  const entries = Object.entries(installed);
  const packages = Object.fromEntries(
    entries.map(([packageName, {version, sha256}]) => [packageName, {version, sha256}])
  );
  postToHost({type: 'cell-packages', name, ecosystem, packages}, generation);
  const needs = Object.fromEntries(entries.map(([packageName, entry]) => [packageName, entry.needs]));
  postToHost({type: 'cell-package-needs', name, needs}, generation);
}

/**
 * What a run downloaded for the packages it installed. A package this webR already had costs nothing.
 * @sideEffect Posts to the host when the run downloaded any.
 */
function postPackageCost(
  name: string,
  generation: number,
  ecosystem: PackageEcosystem,
  packages: LanePackages,
  bytes: number
): void {
  const names = Object.keys(packages).toSorted();
  if (bytes > 0 && names.length > 0) {
    postToHost({type: 'cell-package-cost', name, ecosystem, packages: names, bytes}, generation);
  }
}

function readLaneRequestInput<Language extends LaneLanguage>(
  language: Language,
  step: Extract<LaneStep, {readonly language: Language}>,
  imported: LaneImports,
  inputs: Readonly<Record<string, LaneInput>>,
  execution: ExecutionAuthority
): LaneRunRequest<Language>['languageInput'] {
  const languages: {readonly [Key in LaneLanguage]: LaneLanguageInfo<Key>} = LANE_LANGUAGES;
  return languages[language].readLanguageInput(step, imported, inputs, execution);
}

/** @sideEffect Creates native lane clients and binds their output. */
function createLanes(): LaneStates {
  const states: Record<string, LaneState<LaneLanguage>> = {};
  for (const language of Object.keys(LANE_LANGUAGES) as RuntimeLanguage[]) {
    const info = LANE_LANGUAGES[language];
    if (info === undefined) {
      continue;
    }
    const cellsInWorker = new Set<string>();
    const lane = info.start({
      onLog: queuePrinted,
      onPackages: (name, generation, ecosystem, packages, bytes) => {
        postInstalledPackages(name, generation, ecosystem, packages);
        postPackageCost(name, generation, ecosystem, packages, bytes);
      },
      onEnd: endedBy => loseWorkerState(cellsInWorker, endedBy)
    });
    states[language] = {lane, cellsInWorker};
  }
  return states as LaneStates;
}

function readLaneInfo(cell: RunCell | CellRun) {
  return 'language' in cell && cell.language !== undefined ? LANE_LANGUAGES[cell.language] : undefined;
}

function readLanePins<Language extends LaneLanguage>(
  language: Language,
  step: Extract<LaneStep, {readonly language: Language}>
): Readonly<Record<string, PackagePin>> {
  const languages: {readonly [Key in LaneLanguage]: LaneLanguageInfo<Key>} = LANE_LANGUAGES;
  return languages[language].readPins?.(step) ?? NO_PACKAGE_PINS;
}

function readRPins(step: Extract<LaneStep, {readonly language: 'r'}>): Readonly<Record<string, PackagePin>> {
  return step.packages ?? NO_PACKAGE_PINS;
}

function readRPackageStore(execution: ExecutionAuthority): string | undefined {
  return execution.packageStores?.r;
}

/** @sideEffect Retires package-owned Python objects while preserving each cell's reader choices. */
function replacePythonPackages(key: string | undefined): void {
  if (key === pythonPackageKey) {
    return;
  }
  pythonPackageKey = key;
  const {lane, cellsInWorker} = lanes.python;
  lane.reset();
  for (const cellName of cellsInWorker) {
    const owner = runByCell.get(cellName);
    if (owner !== undefined) {
      owner.nativeDisplay = undefined;
      releaseNativeTable(owner);
    }
    outcomeByCell.delete(cellName);
    exportsByCell.delete(cellName);
  }
  cellsInWorker.clear();
}

/** @sideEffect Queues a lane's cell's printing as its log, as a TypeScript cell's `console` is. */
function queuePrinted(
  cellName: string,
  generation: number,
  entries: readonly {readonly level: LogLevel; readonly text: string}[],
  omitted: number
): void {
  logQueue.omit(cellName, generation, omitted);
  for (const {level, text} of entries) {
    if (logQueue.add(cellName, generation, level, text)) {
      NATIVE_CONSOLE[level](`[cell:${cellName}]`, text);
    }
  }
}

/** @sideEffect Retires the current native incarnation, including a display refused before acceptance. */
function retireNativeCell(cellName: string, owner: CellRun | undefined): void {
  if (owner === undefined || !checkIsNativeLanguage(owner.language) || runByCell.get(cellName) !== owner) {
    return;
  }
  const {lane, cellsInWorker} = lanes[owner.language];
  const laneName = readLaneName(cellName);
  laneNameByCell.delete(cellName);
  lane.dropCell(laneName, computeLaneModulePath(owner.language, laneName));
  cellsInWorker.delete(cellName);
  owner.nativeDisplay = undefined;
  releaseNativeTable(owner);
}

/**
 * Every cell that finished in a lane's Worker lost its objects with it, so each counts as not
 * finished, and runs again in order with the cells that read it. The cell that ended the Worker isn't
 * among them, so a cell that ends its language each time it runs doesn't run forever.
 * @sideEffect Empties `cellsInWorker`, writes `outcomeByCell` and `heldBack`, and queues the reruns.
 */
function loseWorkerState(cellsInWorker: Set<string>, endedBy: string | undefined): void {
  const lost = [...cellsInWorker];
  cellsInWorker.clear();
  if (endedBy !== undefined) {
    heldBack.add(endedBy);
  }
  for (const cellName of lost) {
    hasWorkerRecovery = true;
    const owner = runByCell.get(cellName);
    if (owner !== undefined) {
      owner.nativeDisplay = undefined;
      releaseNativeTable(owner);
    }
    outcomeByCell.delete(cellName);
    queueRerun(cellName, 'change');
  }
}

/** @sideEffect Stops the cell in whichever lane is running it. */
function stopLaneCell(cellName: string): void {
  const step = readOwnedStep(cellName);
  if (step === undefined) {
    return;
  }
  if (!('source' in step)) {
    stopPendingScriptCell(cellName);
    return;
  }
  if (lanes[step.language].lane.stop(readLaneName(cellName))) {
    stoppedSteps.add(step);
  }
}

function readOwnedStep(cellName: string): CellStep | undefined {
  const owner = runByCell.get(cellName);
  return (
    owner?.execution.steps.find(candidate => candidate.name === cellName) ??
    notebook.steps.find(candidate => candidate.name === cellName)
  );
}

/** @sideEffect Stops owned effects and pending display discovery until the cell publishes. */
function stopPendingScriptCell(cellName: string): void {
  const cellRun = runByCell.get(cellName);
  if (cellRun === undefined || cellRun.readHasFinished()) {
    return;
  }
  cellRun.stopEffects();
}

/** A lane's error is already the cell's own words, with only its own lines, so it's sent as it is. */
function describeLaneError(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, MAX_ERROR_LENGTH);
}

/**
 * A run that fails keeps its tracker, so a change to what it read runs it again.
 * @sideEffect Evaluates the cell, replaces its module, and posts its result.
 */
async function evaluateCell(
  execution: ExecutionAuthority,
  step: TypeScriptStep,
  view: MountedView | undefined,
  startedAt: number
): Promise<StepOutcome> {
  const {name} = step;
  const runId = execution.runId;
  const generation = readExecutionGeneration(execution, name);
  const cellRun = createCellRun(
    name,
    view,
    change => invalidateCell(readCurrentName(name, generation), change),
    readLanguage(step),
    step.captured?.graph.ownerByCell.get(name),
    execution
  );
  runByCell.set(name, cellRun);
  const bodyPreludeUrl = createModuleUrl(computeBodyPreludeSource(name, cellRun.key));
  const preludeUrlByModule = createCellPreludeUrls(name, cellRun.key);
  const created: {moduleUrl: string | undefined} = {moduleUrl: undefined};
  try {
    warmCellFiles(step, execution);
    const parts = prepareCellModuleParts(step, cellRun.key, bodyPreludeUrl, preludeUrlByModule, execution);
    const label = step.captured?.graph.labelByCell.get(name) ?? name;
    const imported = await Promise.race([
      importCellModule(parts, cellRun, created, label, readFileOwner(step)),
      cellRun.disposed.then(() => undefined)
    ]);
    cellRun.endBody();
    await Promise.race([cellRun.prepareDisplay(), cellRun.disposed]);
    cellRun.throwIfFailed();
    return finishCellModule(runId, name, cellRun, imported, created.moduleUrl, startedAt);
  } catch (error) {
    return failCellModule(runId, step, cellRun, error, created.moduleUrl, startedAt);
  } finally {
    // Captured modules borrow cache-owned URLs. Only this run's SDK preludes are retired here.
    URL.revokeObjectURL(bodyPreludeUrl);
    for (const [specifier] of BUILT_IN_MODULES) {
      revokeModuleUrl(preludeUrlByModule.get(specifier));
    }
  }
}

/** @sideEffect Creates only the cell-run-owned SDK bindings, before optional owner aliases are added. */
function createCellPreludeUrls(cellName: string, runKey: number): Map<string, string> {
  const urls = new Map<string, string>();
  for (const [specifier, names] of BUILT_IN_MODULES) {
    if (specifier !== REACT_MODULE_SPECIFIER) {
      urls.set(specifier, createModuleUrl(computeModulePreludeSource(cellName, runKey, specifier, names)));
    }
  }
  return urls;
}

/** @sideEffect Links owner imports and creates the real run's optional SDK preludes. */
function prepareCellModuleParts(
  step: TypeScriptStep,
  runKey: number,
  bodyPreludeUrl: string,
  preludeUrlByModule: Map<string, string>,
  execution: ExecutionAuthority
) {
  const imports = readCellSourceImports(step);
  let moduleUrlByPackage = execution.moduleUrlByPackage;
  let reactBinding: string | undefined;
  if (step.captured !== undefined) {
    moduleUrlByPackage = step.context.moduleUrlByPackage;
    reactBinding = step.context.moduleByBuiltIn.get(REACT_MODULE_SPECIFIER);
  }
  addReactPrelude(preludeUrlByModule, step.name, runKey, moduleUrlByPackage, imports, reactBinding);
  if (step.captured !== undefined) {
    bindCapturedSdkPreludes(preludeUrlByModule, step.context.moduleByBuiltIn);
    bindCapturedImports(step.captured, step.context, imports, preludeUrlByModule);
  }
  return {
    cellName: step.name,
    javascript: step.javascript,
    imports,
    bodyPreludeUrl,
    preludeUrlByModule,
    moduleUrlByCell: step.captured === undefined ? moduleUrlByCell : undefined,
    moduleUrlByPackage
  };
}

/** @sideEffect Gives private SDK imports the same real-run binding as their canonical SDK name. */
function bindCapturedSdkPreludes(preludes: Map<string, string>, bindings: ReadonlyMap<string, string>): void {
  for (const [specifier, binding] of bindings) {
    const url = preludes.get(specifier);
    if (url !== undefined) {
      preludes.set(binding, url);
    }
  }
}

function readCellSourceImports(step: TypeScriptStep): readonly TypeScriptImport[] {
  const imports =
    step.captured === undefined
      ? listTypeScriptImports(step.javascript)
      : step.captured.importsByModule.get(step.name);
  if (imports === undefined) {
    throw new Error(`Typerion couldn't read the compiled imports of cell ${step.name}.`);
  }
  return imports;
}

/** @sideEffect Adds borrowed owner URLs only after their real execution barriers have settled. */
function bindCapturedImports(
  captured: CapturedExecution,
  context: CapturedModuleContext,
  imports: readonly TypeScriptImport[],
  moduleUrls: Map<string, string>
): void {
  for (const entry of imports) {
    if (moduleUrls.has(entry.specifier)) {
      continue;
    }
    const target = context.moduleByImport.get(entry.specifier);
    if (target !== undefined) {
      moduleUrls.set(entry.specifier, captured.modules.readModuleUrl(target));
    }
  }
}

/** @sideEffect Settles only the current failed body, preserving its file controls and tracker. */
async function failCellModule(
  runId: number,
  step: TypeScriptStep,
  cellRun: CellRun,
  error: unknown,
  createdModuleUrl: string | undefined,
  startedAt: number
): Promise<StepOutcome> {
  const {name} = step;
  cellRun.endBody();
  if (runByCell.get(name) !== cellRun) {
    return 'skipped';
  }
  cellRun.stopEffects();
  const durationMs = performance.now() - startedAt;
  const failure = await explainMissingNameError(
    cellRun.execution,
    name,
    describeCellError(error, step, cellRun.execution)
  );
  if (runByCell.get(name) !== cellRun) {
    revokeModuleUrl(createdModuleUrl);
    return 'skipped';
  }
  chartIdentities.forget(name);
  const finishedControls = cellRun.controls.finish({});
  const failed = {
    type: 'cell-failed' as const,
    runId,
    name,
    durationMs,
    error: failure,
    ...readFailureMetadata(error)
  };
  postFailedControls(failed, cellRun.controls, finishedControls);
  cellRun.controls.releaseBody();
  removeModuleUrl(name);
  revokeModuleUrl(createdModuleUrl);
  return 'failed';
}

/** @sideEffect Publishes failure controls within the chart metadata budget. */
function postFailedControls(
  failed: Extract<RuntimeMessageBody, {readonly type: 'cell-failed'}>,
  session: ControlSession,
  finishedControls: readonly ControlDescriptor[]
): void {
  // A file control kept from an earlier run stays even if this body made no control.
  if (finishedControls.length === 0 && !checkHasFileControls(keptControlsByCell.get(failed.name))) {
    postToHost(failed);
    return;
  }
  const controls = finishedControls.filter(checkIsDrawableControl);
  const controlState = readDrawableControlState(session, controls);
  if (checkPickMetadataBudget({...failed, controls, controlState}, 'message')) {
    postToHost({...failed, controls, controlState});
    return;
  }
  const retained = controls.filter(control => control.kind !== 'chartPick');
  postToHost({
    ...failed,
    controls: retained,
    controlState: readDrawableControlState(session, retained)
  });
}

/** Associates the consumed body snapshot only with controls the failure can publish. */
function readDrawableControlState(
  session: ControlSession,
  controls: readonly ControlDescriptor[]
): readonly ControlSnapshot[] {
  const controlIds = new Set<number>();
  for (const control of controls) {
    controlIds.add(control.id);
  }
  return session.acknowledge().filter(snapshot => controlIds.has(snapshot.id));
}

/** @sideEffect Adds the optional, lock-pinned React bridge to this run. */
function addReactPrelude(
  preludeUrlByModule: Map<string, string>,
  cellName: string,
  runKey: number,
  moduleUrlByPackage: ReadonlyMap<string, string>,
  imports: readonly TypeScriptImport[],
  binding: string | undefined
): void {
  if (!imports.some(entry => entry.specifier === REACT_MODULE_SPECIFIER || entry.specifier === binding)) {
    return;
  }
  preludeUrlByModule.set(
    REACT_MODULE_SPECIFIER,
    createModuleUrl(computeReactModuleSource(cellName, runKey, moduleUrlByPackage))
  );
}

/**
 * A retired import cannot publish into a new cell with the same name.
 * @sideEffect Publishes the cell's controls and exports, and starts watching their changes.
 */
function finishCellModule(
  runId: number,
  name: string,
  cellRun: CellRun,
  imported: ImportedCellModule | undefined,
  createdModuleUrl: string | undefined,
  startedAt: number
): StepOutcome {
  if (imported === undefined || runByCell.get(name) !== cellRun) {
    revokeModuleUrl(createdModuleUrl);
    return 'skipped';
  }
  const {namespace, moduleUrl} = imported;
  cellRun.endBody();
  freezeCellExports(namespace);
  const exports = Object.keys(namespace)
    .slice(0, MAX_EXPORTS)
    .map(exportName => describeExport(exportName, namespace[exportName]));
  const controls = cellRun.controls.finish(namespace);
  releaseUnusedChartIdentity(name, controls);
  const result = computeFinished(
    {runId, name, exports, controls, columns: readSqlColumns(cellRun, namespace)},
    cellRun.readDisplay(),
    cellRun.controls.acknowledge()
  );
  const pendingControlChanges: {readonly controlId: number; readonly value: ControlValue}[] = [];
  cellRun.watchControls((controlId, value) => {
    if (!cellRun.readHasFinished()) {
      pendingControlChanges.push({controlId, value});
      return;
    }
    postToHost({type: 'control-changed', name, controlId, value}, cellRun.generation);
  });
  watchSignalExports(name, cellRun, exports, namespace);
  checkIsReadable(result);
  // Export previews, control recovery and watch initialization can all execute authored reads.
  cellRun.throwIfFailed();
  readCellRun(name, cellRun.key);
  replaceModuleUrl(name, moduleUrl);
  exportsByCell.set(name, {language: 'typescript', values: namespace, code: {}});
  postToHost({...result, durationMs: performance.now() - startedAt});
  postLeakedGlobals(name, cellRun);
  cellRun.controls.releaseBody();
  cellRun.markFinished();
  for (const {controlId, value} of pendingControlChanges) {
    postToHost({type: 'control-changed', name, controlId, value}, cellRun.generation);
  }
  pendingControlChanges.length = 0;
  return 'finished';
}

/** A SQL cell's result columns, which its query's rows carry, for the host to record. */
function readSqlColumns(cellRun: CellRun, namespace: Readonly<Record<string, unknown>>) {
  const {rows} = namespace;
  return isQueryCell(cellRun) && Array.isArray(rows) ? readTableColumns(rows) : undefined;
}

/**
 * Follows the signals a cell exports, so each preview reads its value as it is now rather than as the
 * cell ran, gathering the changes into one message every `EXPORT_PREVIEW_MS`.
 * @sideEffect Watches the signals until the cell's run ends, and posts their changes to the host.
 */
function watchSignalExports(
  cellName: string,
  cellRun: CellRun,
  shown: readonly {readonly name: string; readonly preview: string}[],
  namespace: Readonly<Record<string, unknown>>
): void {
  const changed = new Map<string, string>();
  const timer: {id: ReturnType<typeof setTimeout> | undefined; isStopped: boolean} = {
    id: undefined,
    isStopped: false
  };
  const send = (): void => {
    timer.id = undefined;
    if (timer.isStopped) {
      return;
    }
    const exports = [...changed].map(([exportName, preview]) => ({name: exportName, preview}));
    changed.clear();
    postToHost({type: 'exports-changed', name: cellName, exports}, cellRun.generation);
  };
  cellRun.scope.addDisposer(() => {
    timer.isStopped = true;
    clearTimeout(timer.id);
    timer.id = undefined;
    changed.clear();
  });
  for (const {name: exportName, preview} of shown) {
    const value = namespace[exportName];
    if (!checkIsSignal(value)) {
      continue;
    }
    const last = {preview};
    cellRun.scope.effect(() => {
      const next = describeSignalPreview(value);
      // An authored preview getter can stop the run before this callback returns.
      if (timer.isStopped || next === last.preview) {
        return;
      }
      last.preview = next;
      changed.set(exportName, next);
      timer.id ??= setTimeout(send, EXPORT_PREVIEW_MS);
    });
  }
}

/**
 * A signal previews as its value, the way its author thinks of it. One whose value throws as it's
 * read, as a computed one may, says so rather than failing.
 */
function describeSignalPreview(value: Signal<unknown>): string {
  try {
    return formatPreview(value.get());
  } catch {
    return UNREADABLE_PREVIEW;
  }
}

/**
 * The cell's module, which imports the runtime's `console` for the cell, and its `fetch` in a run that
 * carries files, unless the cell declares its own at the top level. A module that fails to parse or
 * link before its body began loads again with fewer of them. A cell's real syntax error fails the same
 * way each time, and its body never runs twice, since a parse or link error comes before any of it runs.
 * @sideEffect Imports the module, and points `created` at its URL.
 */
async function importCellModule(
  parts: Omit<Parameters<typeof computeCellModuleSource>[0], 'bindings'>,
  cellRun: CellRun,
  created: {moduleUrl: string | undefined},
  label: string,
  owner: FileOwner
): Promise<ImportedCellModule> {
  for (const bindings of readPreludeChoices(owner, cellRun.execution).slice(0, -1)) {
    const imported = await tryCellModule(
      importModuleSource(computeCellModuleSource({...parts, bindings}), label, cellRun, created),
      cellRun
    );
    if (imported !== undefined) {
      return imported;
    }
    revokeModuleUrl(created.moduleUrl);
  }
  return importModuleSource(computeCellModuleSource({...parts, bindings: []}), label, cellRun, created);
}

/**
 * The module, or `undefined` when it failed to parse or link before its body began, so it can load
 * again with fewer bindings.
 * @throws Every other failure.
 */
async function tryCellModule(
  importing: Promise<ImportedCellModule>,
  cellRun: CellRun
): Promise<ImportedCellModule | undefined> {
  try {
    return await importing;
  } catch (error) {
    if (cellRun.readIsAbandoned() || !checkIsBeforeBody(error, cellRun)) {
      throw error;
    }
    return undefined;
  }
}

/**
 * Starts loading the files the notebook's own cell names, so each is there when it asks.
 * @throws When the cell names a listed file in another case, which no read would find.
 */
function warmCellFiles(step: TypeScriptStep, execution: ExecutionAuthority): void {
  const miscased = readFileOwner(step) === 'notebook' ? execution.files.warm(step.javascript) : undefined;
  if (miscased !== undefined) {
    throw new Error(miscased);
  }
}

/** A run that carries files gives the notebook's own cells their `fetch`, which reads them. */
function readPreludeChoices(
  owner: FileOwner,
  execution: ExecutionAuthority
): readonly (readonly PreludeBinding[])[] {
  return owner === 'notebook' && execution.files.listPaths().length > 0
    ? FILE_PRELUDE_BINDINGS
    : PRELUDE_BINDINGS;
}

/** An imported notebook's cells read their own notebook's files, which the run doesn't list. */
function readOwnFiles(
  importedFrom: string | undefined,
  execution: ExecutionAuthority
): DataFileReader | undefined {
  return importedFrom === undefined ? execution.files : undefined;
}

/** The run's lock lists the root notebook's files, which an imported notebook's cells can't read. */
function readFileOwner(step: TypeScriptStep): FileOwner {
  return step.captured === undefined || step.captured.roots.has(step.name) ? 'notebook' : 'imported';
}

/** A parse or link error, which comes before any of the cell's body runs. */
function checkIsBeforeBody(error: unknown, cellRun: CellRun): boolean {
  return error instanceof SyntaxError && !cellRun.readHasBodyBegun();
}

/**
 * A cell's packages load as its module does, so a graph that stops arriving fails it rather than hold
 * the run forever. Once the body begins, it may wait as long as it likes.
 * @sideEffect Imports the source as a blob module, and points `created` at its URL.
 */
async function importModuleSource(
  source: string,
  cellName: string,
  cellRun: CellRun,
  created: {moduleUrl: string | undefined}
): Promise<ImportedCellModule> {
  const moduleUrl = createModuleUrl(source);
  created.moduleUrl = moduleUrl;
  cellNameByModuleUrl.set(moduleUrl, cellName);
  const namespace = (await importModule(moduleUrl, {
    fetched: cellRun.bodyBegun,
    onStall: cellRun.abandon
  })) as Readonly<Record<string, unknown>>;
  return {namespace, moduleUrl};
}

/**
 * @sideEffect Replaces the view frame's document, and writes `viewByCell`.
 */
async function mountCellView(execution: ExecutionAuthority, step: TypeScriptStep): Promise<ViewMount> {
  if (step.viewShell === undefined) {
    viewByCell.delete(step.name);
    return {kind: 'mounted', view: undefined};
  }
  try {
    const view = await mountView(step.name, step.viewShell, parentOrigin, () => untrack(() => theme.get()));
    if (!execution.liveNames.has(step.name)) {
      clearView(view);
      return {kind: 'mounted', view: undefined};
    }
    rememberViewTheme(view.document);
    viewByCell.set(step.name, view);
    view.element.toggleAttribute('data-view-hidden', hiddenCells.has(step.name));
    // After each mount, since writing a view's document drops its styles and listeners.
    packageStyles.attach(view.document);
    packageGlobals.attach(view);
    attachViewGestures(view);
    return {kind: 'mounted', view};
  } catch (error) {
    viewByCell.delete(step.name);
    return {kind: 'failed', error};
  }
}

/** @sideEffect Seeds a fresh runtime once, leaving later reruns to the cell's live kept controls. */
function restoreCellControls(step: CellStep): void {
  if (step.restoreControls !== undefined && !keptControlsByCell.has(step.name)) {
    keptControlsByCell.set(step.name, step.restoreControls);
  }
}

/**
 * An effect made after the run ended, as by a timer it left behind, stops at once.
 * @sideEffect Creates run-owned controls, bindings and teardown state.
 */
function createCellRun(
  cellName: string,
  view: MountedView | undefined,
  onInvalidate: (change: Invalidation) => void,
  language: CellLanguage,
  importedFrom: string | undefined,
  execution: ExecutionAuthority
): CellRun {
  const generation = readExecutionGeneration(execution, cellName);
  const kind = LANGUAGES[CELL_LANGUAGE_BY_RUNTIME[language]].kind;
  const state: {
    tracking: ReturnType<typeof beginTracking> | undefined;
    isTrackingEnded: boolean;
    previousDisposer: typeof runningBody.addDisposer;
    isBodyDone: boolean;
    isFinished: boolean;
    isStopped: boolean;
    isDisposed: boolean;
    isAbandoned: boolean;
    failure: {readonly error: unknown} | undefined;
    /** The page's global names as a TypeScript body began, after its imports had loaded. */
    globalsAtBody: ReadonlySet<string> | undefined;
    leakedGlobals: readonly string[];
  } = {
    globalsAtBody: undefined,
    leakedGlobals: [],
    tracking: undefined,
    isTrackingEnded: false,
    previousDisposer: undefined,
    isBodyDone: false,
    isFinished: false,
    isStopped: false,
    isDisposed: false,
    isAbandoned: false,
    failure: undefined
  };
  const key = nextRunKey.value;
  // The ES2023 target uses the synchronous Promise constructor to initialize its disposal callback.
  let resolveDisposed: () => void;
  let rejectDisposed!: (error: unknown) => void;
  const disposed = new Promise<void>((resolve, reject) => {
    resolveDisposed = resolve;
    rejectDisposed = reject;
  });
  nextRunKey.value += 1;
  const body: {resolve: () => void} = {resolve: () => undefined};
  const bodyBegun = new Promise<void>(resolve => {
    body.resolve = resolve;
  });
  const scope = createRunScope(state);
  const {effect: runEffect, addDisposer, stopEffects} = scope;
  const finishFrames = packageGlobals.beginRun(addDisposer);
  packageGlobals.setVisibility(addDisposer, hiddenCells.has(cellName) ? 'hidden' : 'visible');
  const controls = createRunControls(cellName, language, execution);
  const placer =
    importedFrom === undefined
      ? controls.placer
      : createImportedPlacer(
          controls.placer,
          () => !state.isBodyDone,
          () => runningBody.placer,
          importedFrom
        );
  const face = createCellFace();
  const chartPreparation = {ready: Promise.resolve()};
  const endTracking = (): void => {
    if (state.tracking === undefined || state.isTrackingEnded) {
      return;
    }
    state.isTrackingEnded = true;
    state.tracking.end();
  };
  const finishSqlInputs = (): void => {
    endTracking();
    if (runningBody.addDisposer === addDisposer) {
      runningBody.addDisposer = state.previousDisposer;
    }
  };
  const modules = createBuiltInModules(
    runEffect,
    placer,
    createRunViewParts(cellName, generation, view, scope, face, state, controls, chartPreparation),
    createRunTextParts(cellName, generation, scope, state, rejectDisposed, execution.runId),
    kind === 'query' ? finishSqlInputs : undefined,
    readOwnFiles(importedFrom, execution)
  );
  const endBody = (): void => {
    if (runningBody.addDisposer === addDisposer) {
      runningBody.addDisposer = undefined;
    }
    if (runningBody.placer === placer) {
      runningBody.placer = undefined;
    }
    controls.endBody();
    face.end();
    state.leakedGlobals = readLeakedGlobals(state);
    state.isBodyDone = true;
    endTracking();
  };
  const cellRun: CellRun = {
    key,
    generation,
    execution,
    language,
    nativeDisplay: undefined,
    nativeTable: undefined,
    nativeTablePicks: undefined,
    beginBody: () => {
      if (kind === 'query') {
        state.previousDisposer = runningBody.addDisposer;
      }
      state.tracking ??= beginTracking(onInvalidate);
      runningBody.addDisposer = addDisposer;
      // TypeScript bodies run one at a time, so the one running now is the one calling, and a global
      // that appears before its body ends is its own.
      if (kind === 'compiled') {
        runningBody.placer = placer;
        state.globalsAtBody = new Set(Object.getOwnPropertyNames(globalThis));
      }
      body.resolve();
    },
    readHasBodyBegun: () => state.tracking !== undefined,
    readLeakedGlobals: () => state.leakedGlobals,
    readHasBodyEnded: () => state.isBodyDone,
    bodyBegun,
    abandon: () => {
      state.isAbandoned = true;
      finishFrames();
    },
    readIsAbandoned: () => state.isAbandoned,
    readModule: specifier => {
      const values = modules[specifier];
      if (values === undefined) {
        throw new Error(`\`${specifier}\` isn't a built-in module.`);
      }
      return values;
    },
    endBody,
    prepareDisplay: () => chartPreparation.ready,
    stopEffects,
    throwIfFailed: () => {
      if (state.failure !== undefined) {
        throw state.failure.error;
      }
    },
    readHasFinished: () => state.isFinished,
    markFinished: () => {
      state.isFinished = true;
      finishFrames();
    },
    dispose: () => {
      state.isDisposed = true;
      state.isAbandoned = true;
      cellRun.nativeDisplay = undefined;
      releaseNativeTable(cellRun);
      resolveDisposed();
      endBody();
      controls.releaseBody('disposed');
      state.tracking?.dispose();
      stopEffects();
    },
    controls,
    disposed,
    readDisplay: () => cellRun.nativeDisplay ?? face.read(),
    // A run that's over shows no table, so a query while the cell runs again waits for the new one's.
    readTable: () => (state.isDisposed ? undefined : (cellRun.nativeTable?.data ?? face.readTable())),
    watchControls: onChange => controls.watch(runEffect, onChange),
    followNativeValues: onChange => controls.follow(runEffect, onChange),
    nativeFileStarts: [],
    scope
  };
  return cellRun;
}

/** @sideEffect Restores retained choices into a session with the language's declaration rules. */
function createRunControls(
  cellName: string,
  language: CellLanguage,
  execution: ExecutionAuthority
): ControlSession {
  const mode = checkIsNativeLanguage(language) ? 'native' : 'body';
  const retention = execution.readerControlCells.has(cellName) ? 'reader' : 'author';
  return createControlSession(cellName, keptControlsByCell.get(cellName) ?? [], mode, retention);
}

function computeReaderControlCells(steps: readonly CellStep[]): ReadonlySet<string> {
  const names = new Set<string>();
  for (const step of steps) {
    if (step.controlRetention === 'reader') {
      names.add(step.name);
    }
  }
  return names;
}

/** @sideEffect Owns effects and teardowns, stopping late registrations immediately. */
function createRunScope(state: {isStopped: boolean}): RunScope {
  const stops = new Set<() => void>();
  const stopEffects = (): void => {
    state.isStopped = true;
    for (const stop of stops) {
      stop();
    }
    stops.clear();
  };
  const runEffect: typeof effect = run => {
    if (state.isStopped) {
      return stopEffects;
    }
    const stop = effect(run);
    if (state.isStopped) {
      stop();
      return stopEffects;
    }
    stops.add(stop);
    return () => {
      stops.delete(stop);
      stop();
    };
  };
  const addDisposer = (dispose: () => void): void => {
    if (state.isStopped) {
      dispose();
      return;
    }
    stops.add(dispose);
  };
  return {effect: runEffect, addDisposer, stopEffects};
}

/** @sideEffect Publishes text and failures only while this run still owns its incarnation. */
function createRunTextParts(
  cellName: string,
  generation: number,
  scope: RunScope,
  state: {
    readonly isStopped: boolean;
    isAbandoned: boolean;
    readonly isFinished: boolean;
    failure: {readonly error: unknown} | undefined;
  },
  rejectDisposed: (error: unknown) => void,
  runId: number
): TextModuleParts {
  const readName = (): string => readCurrentName(cellName, generation);
  const checkIsActive = (): boolean =>
    !state.isStopped && !state.isAbandoned && generationByCell.get(readName()) === generation;
  return {
    effect: scope.effect,
    checkIsActive,
    onText: values => {
      if (checkIsActive()) {
        const message = {type: 'cell-text' as const, name: readName(), values};
        postToHost(message, generation);
      }
    },
    onError: error => {
      if (!checkIsActive()) {
        return;
      }
      state.failure = {error};
      state.isAbandoned = true;
      rejectDisposed(error);
      scope.stopEffects();
      if (!state.isFinished) {
        return;
      }
      const name = readName();
      outcomeByCell.set(name, 'failed');
      removeModuleUrl(name);
      postToHost({
        type: 'cell-failed',
        runId,
        name,
        durationMs: 0,
        error: describeError(error),
        ...readFailureMetadata(error)
      });
    }
  };
}

/** @sideEffect Binds view callbacks to this incarnation and its teardown state. */
function createRunViewParts(
  cellName: string,
  generation: number,
  view: MountedView | undefined,
  scope: CellRun['scope'],
  face: ViewModuleParts['face'],
  state: {readonly isDisposed: boolean; readonly isStopped: boolean; readonly isAbandoned: boolean},
  controls: ControlSession,
  preparation: {ready: Promise<void>}
): ViewModuleParts {
  const readName = (): string => readCurrentName(cellName, generation);
  return {
    binding: view === undefined ? undefined : {...view, theme},
    scope,
    pageText: {
      onLegend: entries => {
        if (!state.isDisposed) {
          postToHost({type: 'cell-legend', name: cellName, entries: [...entries]}, generation);
        }
      },
      onCaption: text => {
        if (!state.isDisposed) {
          postToHost({type: 'cell-caption', name: cellName, text}, generation);
        }
      },
      onReadout: text => {
        if (!state.isDisposed) {
          postToHost({type: 'cell-readout', name: cellName, text}, generation);
        }
      }
    },
    visible: readVisible(cellName),
    theme,
    reducedMotion,
    face,
    selectChart: (figureText, options, source) => {
      const readIsCurrent = (): boolean =>
        !state.isDisposed &&
        !state.isStopped &&
        !state.isAbandoned &&
        generationByCell.get(readName()) === generation;
      if (!readIsCurrent()) {
        throw new Error(`cell:${readName()}'s run ended before it drew its chart.`);
      }
      const binding = createChartPick({
        placer: controls.placer,
        bindingId: readChartBindingId(readName(), figureText, options, 'every-run'),
        source,
        options,
        readIsCurrent: readIsCurrent
      });
      preparation.ready = binding.ready;
      return binding;
    },
    selectRows: (data, rows, selection) => {
      if (state.isDisposed) {
        throw new Error(`cell:${readName()}'s run ended before it drew its table.`);
      }
      return withTableSelectionGeneration(generation, () =>
        tableSelections.bind(readName(), data, rows, selection)
      );
    }
  };
}

/** @sideEffect Retains a logical figure identity only while its figure and pick stay the same. */
function readChartBindingId(
  cellName: string,
  figureText: string,
  options: ChartPickOptions,
  life: ChartIdentityLife
): string {
  return chartIdentities.read(cellName, {
    figureText,
    options,
    generation: generationByCell.get(cellName),
    life
  });
}

/** @sideEffect Retires the chart binding when the completed cell no longer has a chart pick. */
function releaseUnusedChartIdentity(cellName: string, controls: readonly ControlDescriptor[]): void {
  if (!controls.some(control => control.kind === 'chartPick')) {
    chartIdentities.forget(cellName);
  }
}

/**
 * @throws For a run that isn't the cell's live one, or one given up on as its modules stopped
 * arriving, so a module that arrives late never runs its body or draws.
 */
function readCellRun(cellName: string, runKey: number): CellRun {
  const cellRun = findCellRun(runKey);
  if (cellRun === undefined || cellRun.readIsAbandoned()) {
    throw new Error(`cell:${cellName}'s run ended before its modules arrived.`);
  }
  return cellRun;
}

/** A live run by its key, since a rename since its modules were made leaves them its earlier name. */
function findCellRun(runKey: number): CellRun | undefined {
  for (const cellRun of runByCell.values()) {
    if (cellRun.key === runKey) {
      return cellRun;
    }
  }
  return undefined;
}

/**
 * Gathers the cells whose reads changed, so one change that several cells read becomes one re-run. A
 * change the cell's own body made starts its next run too, until too many in a row stop it as a loop.
 * @sideEffect Queues a re-run when none is waiting, or posts the loop's failure.
 */
function invalidateCell(cellName: string, change: Invalidation): void {
  if (!notebook.steps.some(step => step.name === cellName)) {
    return;
  }
  if (countSelfReruns(cellName, change.timing) > MAX_SELF_RERUNS) {
    stopLoop(cellName, change.signals);
    return;
  }
  queueRerun(cellName, readCause(change));
}

/** A change made after the body, while a tick's flush runs, is the tick's. */
function readCause(change: Invalidation): RerunCause {
  return tickWindow.isOpen && change.timing === 'after-body' ? 'tick' : 'change';
}

/**
 * A cell any change reached runs, whatever ticks reached it too.
 * @sideEffect Queues a re-run when none is waiting.
 */
function queueRerun(cellName: string, cause: RerunCause): void {
  const execution = notebook.execution;
  if (checkIsCoveredTick(execution, cellName, cause)) {
    return;
  }
  const isFirst = invalidated.size === 0;
  if (invalidated.get(cellName) !== 'change') {
    invalidated.set(cellName, cause);
  }
  if (isFirst) {
    queueWork(rerunInvalidated);
  }
}

function checkIsCoveredTick(
  execution: ExecutionAuthority | undefined,
  name: string,
  cause: RerunCause
): boolean {
  return (
    cause === 'tick' &&
    execution !== undefined &&
    runScheduler.findHasQueued((batch, step) => batch.execution === execution && step.name === name)
  );
}

/**
 * How many runs in a row the cell has started itself, counting this one. A change from outside its body
 * ends the streak.
 * @sideEffect Writes `selfRerunsByCell`.
 */
function countSelfReruns(cellName: string, timing: Invalidation['timing']): number {
  const selfReruns = timing === 'during-body' ? (selfRerunsByCell.get(cellName) ?? 0) + 1 : 0;
  selfRerunsByCell.set(cellName, selfReruns);
  return selfReruns;
}

/** @sideEffect Stops the cell's effects, and posts its failure. */
function stopLoop(cellName: string, signals: readonly Signal<unknown>[]): void {
  const owner = runByCell.get(cellName);
  if (owner === undefined) {
    return;
  }
  owner.stopEffects();
  outcomeByCell.set(cellName, 'failed');
  const names = [...new Set(signals.map(read => exportNameBySignal.get(read)))];
  const named = names.map(name => (name === undefined ? 'a signal of its own' : `\`${name}\``)).join(' and ');
  const error = `This cell sets ${named}, which it also reads, so each run started the next. It stopped after ${MAX_SELF_RERUNS} runs in a row. Set it in an effect, or read it with \`untrack\`.`;
  postToHost({type: 'cell-failed', runId: owner.execution.runId, name: cellName, durationMs: 0, error});
}

/** @sideEffect Permanently removes cells and their queued work without disturbing the other cells. */
function dropCells(names: readonly string[]): void {
  const dropped = new Set(names);
  for (const pending of pendingRuns) {
    retainPendingRoots(pending, dropped);
  }
  if (notebook.captured !== undefined) {
    retainActiveRoots(notebook.captured, names, dropped);
  }
  notebook.steps = notebook.steps.filter(step => {
    if (dropped.has(step.name)) {
      stoppedSteps.delete(step);
      return false;
    }
    return true;
  });
  tableSelections.dropCells([...dropped]);
  for (const name of dropped) {
    retireCellIncarnation(name);
  }
  refreshHeldCells();
  pruneViewThemes();
}

/** @sideEffect Removes a retired owner's runtime resources and native namespace membership. */
function retireCellIncarnation(name: string): void {
  generationByCell.delete(name);
  chartIdentities.forget(name);
  heldCells.delete(name);
  pendingStarts.delete(name);
  dropCell(name);
  keptControlsByCell.delete(name);
  visibleByCell.delete(name);
  hiddenCells.delete(name);
  invalidated.delete(name);
  staleCells.delete(name);
  selfRerunsByCell.delete(name);
  logQueue.drop(name);
  const laneName = readLaneName(name);
  laneNameByCell.delete(name);
  for (const [language, {lane}] of Object.entries(lanes)) {
    lane.dropCell(laneName, LANE_LANGUAGES[language as LaneLanguage].computeModulePath(laneName));
  }
  heldBack.delete(name);
}

/** @sideEffect Releases dropped root ownership and includes its now-unreachable private bodies. */
function retainActiveRoots(
  captured: CapturedExecution,
  names: readonly string[],
  dropped: Set<string>
): void {
  for (const name of names) {
    captured.roots.delete(name);
  }
  const retained = retainCapturedGraph(captured.graph, captured.roots);
  captured.lifetime.graph = retained;
  settleCapturedLifetime(captured);
  captured.graph = retained;
  for (const step of notebook.steps) {
    if (!retained.names.has(step.name)) {
      dropped.add(step.name);
    }
  }
}

/** @sideEffect Prunes queued owners and their private incarnations before their manifest can start. */
function retainPendingRoots(pending: PendingRun, dropped: ReadonlySet<string>): void {
  pending.execute = pending.execute?.filter(name => !dropped.has(name));
  if (pending.dependencies === undefined) {
    pending.cells = pending.cells.filter(cell => !dropped.has(cell.name));
    pending.cellGenerations = pending.cellGenerations.filter(cell => !dropped.has(cell.name));
    pending.heldCells = pending.heldCells.filter(name => !dropped.has(name));
    return;
  }
  const graph = prepareCapturedGraph(pending.cells, pending.dependencies, pending.moduleUrlByPackage);
  const roots = new Set(graph.rootNames);
  for (const name of dropped) {
    roots.delete(name);
  }
  const retained = retainCapturedGraph(graph, roots);
  pending.cells = retained.rootCells;
  pending.dependencies = retained.dependencies;
  pending.cellGenerations = pending.cellGenerations.filter(cell => retained.names.has(cell.name));
  pending.heldCells = pending.heldCells.filter(name => retained.rootNames.has(name));
}

/** @sideEffect Retires the cell's resources without clearing its completed view document. */
function dropCell(cellName: string): void {
  stopCellRun(cellName);
  runByCell.delete(cellName);
  outcomeByCell.delete(cellName);
  const view = viewByCell.get(cellName);
  if (view !== undefined) {
    packageStyles.detach(view.document);
    packageGlobals.detach(view);
  }
  viewByCell.delete(cellName);
  removeModuleUrl(cellName);
}

/** @sideEffect Clears a view whose mount completed after its step retired. */
function clearView(view: MountedView): void {
  view.document.open();
  view.document.write('<!doctype html><html><head></head><body></body></html>');
  view.document.close();
}

/** @sideEffect Stops the cell's run, and writes `keptControlsByCell`. */
function stopCellRun(cellName: string): void {
  const cellRun = runByCell.get(cellName);
  if (cellRun !== undefined) {
    keptControlsByCell.set(cellName, cellRun.controls.keep());
    cellRun.dispose();
  }
}

/**
 * A deferred export's first items stand for it on the page, with its whole length, until a cell in
 * another language imports it.
 * @sideEffect Moves deferred previews out of `result.exports`.
 */
function takeDeferredPreviews(result: FinishedLaneResult): Readonly<Record<string, unknown>> {
  const previews: Record<string, unknown> = Object.create(null);
  const exports = result.exports as Record<string, unknown>;
  for (const [name, length] of Object.entries(result.deferred ?? {})) {
    const preview = exports[name];
    if (!Array.isArray(preview)) {
      throw new Error(`A deferred export, ${name}, arrived without its first items.`);
    }
    preview.length = length;
    previews[name] = preview;
    delete exports[name];
  }
  return previews;
}

/** A shared value, or the first items standing for a deferred one, or `undefined` when there's neither. */
function readSharedOrPreview(shared: SharedExports, name: string): {readonly value: unknown} | undefined {
  if (Object.hasOwn(shared.values, name)) {
    return {value: shared.values[name]};
  }
  const deferred = deferredByExports.get(shared);
  return deferred !== undefined && Object.hasOwn(deferred.previews, name)
    ? {value: deferred.previews[name]}
    : undefined;
}

/**
 * Builds the JavaScript form of each deferred export a cell in another language imports, once per
 * producing run, and protects it as any shared plain data is. Too much data fails the importing cell.
 * A TypeScript cell that imports names from a cell shares only those, so its module reads nothing
 * else. Any other kind of import shares them all.
 * @sideEffect Asks each producer's lane, then freezes and records its values.
 */
async function shareImportedValues(step: CellStep, language: CellLanguage): Promise<void> {
  for (const cellName of step.cellImports ?? []) {
    await shareImportedCell(step, cellName, language);
  }
}

/** @sideEffect Shares the names `step` reads of `cellName`'s deferred exports. */
async function shareImportedCell(step: CellStep, cellName: string, language: CellLanguage): Promise<void> {
  const deferred = readImportedDeferred(cellName, language);
  if (deferred === undefined) {
    return;
  }
  const named = 'javascript' in step ? listNamedImports(step.javascript, cellName) : undefined;
  await queueDeferredShare(deferred, named ?? [...deferred.pending]);
}

/** A cell's exports still waiting for a JavaScript form, when a cell in another `language` reads them. */
function readImportedDeferred(cellName: string, language: CellLanguage): DeferredExports | undefined {
  const shared = exportsByCell.get(cellName);
  const deferred = shared === undefined ? undefined : deferredByExports.get(shared);
  return deferred?.language === language ? undefined : deferred;
}

/** @sideEffect Shares `names` after any share of the same cell already under way. */
function queueDeferredShare(deferred: DeferredExports, names: readonly string[]): Promise<void> {
  const sharing = deferred.tail.then(() => shareDeferredValues(deferred, names));
  deferred.tail = sharing.catch(() => undefined);
  return sharing;
}

/**
 * The names a module imports from `cell:<cellName>`, or `undefined` when any import of it isn't a plain
 * named import, such as a namespace import or a re-export, and so may read every name.
 */
function listNamedImports(javascript: string, cellName: string): readonly string[] | undefined {
  const clauses = listSpecifierIndexes(javascript, `cell:${cellName}`).map(
    index => NAMED_IMPORT_CLAUSE.exec(javascript.slice(0, index))?.[1]
  );
  const braces = clauses.filter(clause => clause !== undefined);
  return braces.length < clauses.length ? undefined : [...new Set(braces.flatMap(listBracedNames))];
}

/** Each value a named import's braces read, by its exported name. */
function listBracedNames(braces: string): readonly string[] {
  return braces
    .split(',')
    .map(part =>
      part
        .trim()
        .split(/\s+as\s+/, 1)
        .join('')
    )
    .filter(name => name !== '' && !name.startsWith('type '));
}

/** Where each single- or double-quoted `specifier` starts in `javascript`, at its opening quote. */
function listSpecifierIndexes(javascript: string, specifier: string): readonly number[] {
  const indexes: number[] = [];
  for (const quote of ["'", '"']) {
    const quoted = `${quote}${specifier}${quote}`;
    for (
      let index = javascript.indexOf(quoted);
      index !== -1;
      index = javascript.indexOf(quoted, index + 1)
    ) {
      indexes.push(index);
    }
  }
  return indexes;
}

/** @sideEffect Asks the producer's lane, then freezes `names`' values and records them in order. */
async function shareDeferredValues(deferred: DeferredExports, names: readonly string[]): Promise<void> {
  const {cellName, language, code, pending} = deferred;
  const unshared = names.filter(name => pending.has(name));
  if (unshared.length === 0) {
    return;
  }
  const laneName = readLaneName(cellName);
  const answer = await lanes[language].lane.shareValues(
    laneName,
    computeLaneModulePath(language, laneName),
    unshared
  );
  if (answer.kind === 'failed') {
    throw new Error(answer.error);
  }
  freezeOwnedData(Object.values(answer.exports));
  Object.assign(code, answer.code);
  for (const name of unshared) {
    pending.delete(name);
  }
  recordSharedValues(deferred.order, deferred.values, answer.exports);
}

/**
 * Shared names keep their `__all__` order, which each importing language lists them in.
 * @sideEffect Rewrites `values` in `order`, with `shared` added.
 */
function recordSharedValues(
  order: readonly string[],
  values: Record<string, unknown>,
  shared: Readonly<Record<string, unknown>>
): void {
  const merged = {...values, ...shared};
  for (const name of order.filter(name => Object.hasOwn(merged, name))) {
    delete values[name];
    values[name] = merged[name];
  }
}

/**
 * An export as the host lists it. A signal is a leaf: its preview follows its value, which the
 * inspector would read from a run that has moved on.
 * @sideEffect Records an exported signal's name.
 */
function describeExport(exportName: string, value: unknown): ExportPreview {
  const preview = describeExportPreview(exportName, value);
  if (checkIsPageElement(value)) {
    return {name: exportName, preview, isPageElement: true};
  }
  return checkIsExpandable(value)
    ? {name: exportName, preview, isExpandable: true}
    : {name: exportName, preview};
}

function checkIsPageElement(value: unknown): boolean {
  if (!isNode(value)) {
    return false;
  }
  try {
    return value.nodeType === Node.ELEMENT_NODE || value.nodeType === Node.DOCUMENT_FRAGMENT_NODE;
  } catch {
    return false;
  }
}

/** Native node checks still work after an element's originating iframe is removed. */
function isNode(value: unknown): value is Node {
  try {
    if (!(value as Node | undefined)?.nodeType) {
      return false;
    }
    return Node.prototype.isSameNode.call(value, value as Node);
  } catch {
    return false;
  }
}

/**
 * Reads a signal's value without subscribing anything. A value that throws as it's read, as a getter
 * or a proxy may, says so rather than failing the cell.
 * @sideEffect Records an exported signal's name.
 */
function describeExportPreview(exportName: string, value: unknown): string {
  try {
    if (!checkIsSignal(value)) {
      return formatPreview(value);
    }
    exportNameBySignal.set(value, exportName);
    return formatPreview(untrack(() => value.get()));
  } catch {
    return UNREADABLE_PREVIEW;
  }
}

/** @sideEffect Creates a blob URL. */
function createModuleUrl(source: string): string {
  return URL.createObjectURL(new Blob([source], {type: 'text/javascript'}));
}

/**
 * Modules that already imported the old URL keep their linked instance, so freeing it is safe.
 * @sideEffect Writes `moduleUrlByCell` and revokes a blob URL.
 */
function replaceModuleUrl(cellName: string, moduleUrl: string): void {
  removeModuleUrl(cellName);
  moduleUrlByCell.set(cellName, moduleUrl);
}

/** @sideEffect Deletes the cell's module URL and exports, and revokes its blob. */
function removeModuleUrl(cellName: string): void {
  for (const modules of readCapturedModules()) {
    modules.invalidate(cellName);
  }
  const moduleUrl = moduleUrlByCell.get(cellName);
  moduleUrlByCell.delete(cellName);
  exportsByCell.delete(cellName);
  for (const {cellsInWorker} of Object.values(lanes)) {
    cellsInWorker.delete(cellName);
  }
  revokeModuleUrl(moduleUrl);
}

function readCapturedModules(): ReadonlySet<CapturedModules> {
  const caches = new Set<CapturedModules>();
  if (notebook.captured !== undefined) {
    caches.add(notebook.captured.modules);
  }
  for (const batch of activeBatches) {
    if (batch.execution.captured !== undefined) {
      caches.add(batch.execution.captured.modules);
    }
  }
  return caches;
}

/** @sideEffect Revokes a cell module's blob, and forgets its name. */
function revokeModuleUrl(moduleUrl: string | undefined): void {
  if (moduleUrl === undefined) {
    return;
  }
  URL.revokeObjectURL(moduleUrl);
  cellNameByModuleUrl.delete(moduleUrl);
}

/** @sideEffect Tells the host the global names a cell's body made, when it made any. */
function postLeakedGlobals(name: string, cellRun: CellRun): void {
  const names = cellRun.readLeakedGlobals().slice(0, MAX_LEAKED_GLOBALS);
  if (names.length > 0) {
    postToHost({type: 'cell-leaked-globals', name, names}, cellRun.generation);
  }
}

/**
 * The global names a TypeScript body made by the time it ends, the page's names now less those it had
 * as the body began. Read once, as the body first ends, so a later global is never the body's.
 */
function readLeakedGlobals(state: {
  readonly isBodyDone: boolean;
  readonly globalsAtBody: ReadonlySet<string> | undefined;
  readonly leakedGlobals: readonly string[];
}): readonly string[] {
  const before = state.globalsAtBody;
  if (state.isBodyDone || before === undefined) {
    return state.leakedGlobals;
  }
  return Object.getOwnPropertyNames(globalThis).filter(
    name => !before.has(name) && checkIsAuthorGlobal(name)
  );
}

/**
 * Whether a new global is one an author would have made to share a value. A name that starts with `__`
 * is a library's own, as Vue's `__VUE__`, and one past a message's text cap is no name an author wrote.
 */
function checkIsAuthorGlobal(name: string): boolean {
  return !name.startsWith(LIBRARY_GLOBAL_PREFIX) && name.length <= MAX_TEXT_LENGTH;
}

/**
 * A cell's result, carrying its figure when it shows one.
 * @throws When the figure is past its kind's cap, naming its size and the cap.
 */
function computeFinished(
  result: Omit<
    Extract<RuntimeMessageBody, {readonly type: 'cell-finished'}>,
    'type' | 'durationMs' | 'display' | 'controlState'
  >,
  display: DisplayValue | undefined,
  controlState: readonly ControlSnapshot[]
): Extract<RuntimeMessageBody, {readonly type: 'cell-finished'}> {
  const finished: Extract<RuntimeMessageBody, {readonly type: 'cell-finished'}> = {
    ...result,
    type: 'cell-finished',
    durationMs: 0
  };
  if (controlState.length > 0) {
    finished.controlState = controlState;
  }
  if (display === undefined) {
    return finished;
  }
  const oversized = describeOversizedFigure(display);
  if (oversized !== undefined) {
    throw new Error(oversized);
  }
  return {...finished, display};
}

/**
 * The host silently drops a message its schema refuses, so fail here instead of seeming never to finish.
 * @throws When the host would refuse the message, naming the field.
 */
function checkIsReadable(message: Extract<RuntimeMessageBody, {readonly type: 'cell-finished'}>): void {
  if (!checkPickMetadataBudget(message, 'message')) {
    throw new Error(
      "This cell's chart-pick metadata exceeds 4 MiB. Reduce categories, bins, or picked points."
    );
  }
  checkIsSchemaReadable(message);
  checkAreControlsReadable(message.controls);
}

function checkIsSchemaReadable(message: Extract<RuntimeMessageBody, {readonly type: 'cell-finished'}>): void {
  const parsed = v.safeParse(runtimeMessageSchema, {...message, channel: RUNTIME_CHANNEL});
  if (!parsed.success) {
    const path = v.getDotPath(parsed.issues[0]) ?? 'result';
    throw new Error(`This cell's ${path} holds what Typerion can't show: ${parsed.issues[0].message}`);
  }
}

function checkAreControlsReadable(controls: readonly ControlDescriptor[]): void {
  const unheld = findUnheldControl(controls);
  if (unheld !== undefined) {
    throw new Error(
      `This cell's controls.${unheld.id} holds a value its control can't, outside its range, step or options.`
    );
  }
}

function readLaneFailureMetadata(result: LaneResult, error: unknown) {
  if (result.kind === 'failed' && result.package !== undefined) {
    return {package: result.package};
  }
  return readFailureMetadata(error);
}

function readFailureMetadata(error: unknown) {
  return readPackageLoadFailure(error) ?? readModuleLoadFailure(error);
}

/** A failed URL identifies the package. Engines that hide it leave the admitted imports as candidates. */
function describeCellError(error: unknown, step: TypeScriptStep, execution: ExecutionAuthority): string {
  if (!checkIsModuleLoadFailure(error)) {
    return describeError(error);
  }
  const candidates = readFailedPackagePins(error, step, execution);
  if (candidates.length === 0) {
    return describeError(error);
  }
  const messages = candidates.map(pin =>
    describePackageFailure({
      ...pin,
      source: 'esm.sh',
      reason: undefined,
      recovery: 'retry-runtime'
    })
  );
  return candidates.length === 1
    ? messages[0]!
    : `One of these packages failed to load:\n${messages.join('\n')}`;
}

function readFailedPackagePins(error: TypeError, step: TypeScriptStep, execution: ExecutionAuthority) {
  const failedUrl = error.message.match(/https?:\/\/[^\s)]+/)?.[0];
  const failedPin = readNpmPackagePin(failedUrl ?? '');
  return failedPin === undefined ? listImportedPackagePins(step, execution) : [failedPin];
}

function listImportedPackagePins(step: TypeScriptStep, execution: ExecutionAuthority) {
  const urls = step.captured === undefined ? execution.moduleUrlByPackage : step.context.moduleUrlByPackage;
  // An implicit package such as `react-dom` is pinned only under a subpath key, so match by pinned name.
  const pins = [...urls.values()].flatMap(url => readNpmPackagePin(url) ?? []);
  return listCellPackages(step.javascript).flatMap(name => pins.find(pin => pin.name === name) ?? []);
}

/** Cut to the cap a message holds, so a cell's huge error still reaches the host. */
function describeError(error: unknown): string {
  return formatError(error, cellNameByModuleUrl).slice(0, MAX_ERROR_LENGTH);
}

async function explainMissingNameError(
  execution: ExecutionAuthority,
  cellName: string,
  message: string
): Promise<string> {
  const name = readMissingName(message);
  if (name === undefined) {
    return message;
  }
  const cells = execution.steps.map(step => {
    if ('source' in step) {
      return {
        name: step.name,
        language: CELL_LANGUAGE_BY_RUNTIME[step.language],
        source: step.source
      };
    }
    return {
      name: step.name,
      language: CELL_LANGUAGE_BY_RUNTIME[LANGUAGES.ts.runtimeName],
      source: 'javascript' in step ? step.javascript : ''
    };
  });
  const line = await findMissingNameImport(cells, cellName, name);
  return line === undefined
    ? message
    : `${message}\n${describeMissingNameImport(line)}`.slice(0, MAX_ERROR_LENGTH);
}

/** @sideEffect Exposes actual queued and running work without a wall-clock settling guess. */
function reportSchedulerActivity(activity: 'busy' | 'idle'): void {
  document.documentElement.setAttribute('data-runtime-state', activity);
}
