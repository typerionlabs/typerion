import type {ResultColumn} from '@typerionlabs/format';
import {notebookDataPinsSchema} from '@typerionlabs/format/data-pins';
import * as v from 'valibot';

import {createDataFileServing} from '#/dataFileServing.ts';
import {watchFrameLiveness} from '#/frameLiveness.ts';
import {checkOwnsViewFrame, computeFrameUrl, FRAME_SANDBOX} from '#/frames.ts';
import {prepareCapturedGraph, retainCapturedGraph} from '#/lib/capturedGraph.ts';
import type {CapturedGraph} from '#/lib/capturedGraph.ts';
import {moveMember, moveRecord} from '#/lib/cellRecords.ts';
import {admitPickMessage} from '#/lib/chartPickAdmission.ts';
import type {RPackageCheck} from '#/sandbox/r/rPackageIndex.ts';
import type {RunDependencies} from '#/schemas/capturedGraph.ts';
import {
  checkIsControlValue,
  controlSnapshotsSchema,
  fileChoiceSchema,
  findUnheldControl
} from '#/schemas/controls.ts';
import type {ControlDescriptor, ControlSnapshot, ControlValue} from '#/schemas/controls.ts';
import type {ChartLimits, ChartRedraw, DisplayValue} from '#/schemas/displays.ts';
import {
  capturedGraphSchema,
  cellNamesSchema,
  checkRunBindings,
  checkRunNames,
  hostMessageSchema,
  MAX_DROP_CELLS,
  MAX_TICK_MS,
  moduleUrlByPackageSchema,
  RUNTIME_CHANNEL,
  runCellsSchema,
  runtimeEnvelopeSchema,
  runtimeMessageSchema
} from '#/schemas/messages.ts';
import type {
  chartRedrawnMessageSchema,
  FrameTheme,
  HostMessage,
  RAnswer,
  RQuestion,
  RunCell,
  RuntimeMessage,
  SqlCheckAnswer
} from '#/schemas/messages.ts';
import type {InspectedLevel} from '#/schemas/outputValues.ts';
import {parsePackageStores} from '#/schemas/packageStores.ts';
import type {PackageStores} from '#/schemas/packageStores.ts';
import type {TableMatch, TablePage, TableQuery, TableSelection} from '#/schemas/tables.ts';

/*
 * Types.
 */

type EnvelopeEvent = v.InferOutput<typeof runtimeEnvelopeSchema>['event'];
type RunCompletion = NonNullable<v.InferOutput<typeof runtimeEnvelopeSchema>['completion']>;

/**
 * A store's answer for one of a notebook's files. `moved` names the version the notebook is at now,
 * when the one asked for is no longer current. A `refused` store's `message` is a finished sentence a
 * person can read, never an error's text, since the cell that asked shows it as it is.
 */
export type FileAnswer =
  | {readonly kind: 'file'; readonly bytes: Uint8Array}
  | {readonly kind: 'moved'; readonly current: string}
  | {readonly kind: 'refused'; readonly message: string};

/** An answer to a question the host asked, which goes to that question rather than the page. */
type AnswerEvent = Extract<
  EnvelopeEvent,
  {
    readonly type:
      | 'pong'
      | 'chart-redrawn'
      | 'table-page'
      | 'table-exported'
      | 'value-inspected'
      | 'export-columns-read'
      | 'sql-checked'
      | 'r-packages-checked'
      | 'r-answered';
  }
>;

/**
 * Cell code shares the runtime's origin, so it can still send any message the runtime could about
 * the cells of a run this host tracks: a result, a log, or a change to one of their controls that the
 * control could hold. Such a message misreports the notebook's own cells, and reaches nothing else.
 * Whoever shows a cell's legend, readout or caption keeps the last run's until a run ends, then shows
 * that run's own, so a run that sets none ends with none.
 */
export type RuntimeHost = {
  /** The admitted requests still owning queued work, live cells or a current manifest. */
  readonly readRetainedRunIds: () => ReadonlySet<number>;
  /**
   * A run sent before the runtime is ready waits for it. Returns the run's id, which every result
   * carries. `moduleUrlByPackage` is the build's, which a TypeScript cell's package imports load from. A
   * cell that imports a package it doesn't hold fails, naming the package. `restoreControls` restores
   * the last acknowledged checkpoint once, preserving author and export identities.
   * `heldCells` defers root cells and their dependents while retaining the complete manifest.
   * `execute` selects root bodies within that manifest. Omit it to run every admitted cell.
   * `dependencies` captures imported modules and their owners without resolving them again.
   * `files` is the lock's `[data]` table, the only files the run's cells can read, and none when absent.
   * @throws For invalid selections, captured graphs, package modules, files or restored controls.
   * @sideEffect Queues a complete manifest and its selected bodies.
   */
  readonly run: (
    cells: readonly RunCell[],
    moduleUrlByPackage?: ReadonlyMap<string, string>,
    options?: {
      readonly heldCells?: readonly string[];
      readonly execute?: readonly string[];
      readonly dependencies?: RunDependencies;
      readonly files?: Readonly<Record<string, string>>;
    }
  ) => number;
  /**
   * Prepares a pinned engine without installing author packages, running cells or releasing held roots.
   * Repeated requests reuse the current engine. Lua requires a Lua cell in the admitted manifest.
   * A request waits for readiness and is discarded if its manifest is replaced or the host is disposed.
   * Does nothing without a current manifest or after disposal.
   * @sideEffect Queues or starts the current manifest's engine.
   */
  readonly preloadEngine: (language: 'python' | 'lua') => void;
  /**
   * Starts held root targets and their imports once, retaining unrelated live modules and controls.
   * Requests own their manifest and incarnations, so retired work cannot start a reused name.
   * @throws For invalid or unknown names, no current manifest, or a disposed host.
   */
  readonly startCells: (names: readonly string[]) => void;
  /**
   * Remounts named view owners and their dependents in the current complete manifest, retaining other
   * cells and their live state. Empty requests do nothing, including after disposal. Duplicates count
   * once. Hidden targets remount without changing visibility. Stopped dependents stay held. Requests
   * wait behind earlier work. A replaced manifest discards the request. A retired target is omitted.
   * @throws For unknown or non-view targets, no current manifest, invalid names, or a disposed host.
   */
  readonly remountViews: (names: readonly string[]) => void;
  /** Dropped before ready, except restored file choices, which wait for their live field. */
  readonly setControl: (cellName: string, controlId: number, value: ControlValue) => void;
  readonly tick: (deltaMs: number) => void;
  /**
   * Ticks move a cell's clocks only while it's on screen. A cell is until the host says otherwise. The
   * latest for each cell is held until the runtime is ready, so a cell that opens off screen starts so.
   */
  readonly setVisible: (cellName: string, isVisible: boolean) => void;
  /** Held until the runtime is ready. */
  readonly setTheme: (theme: FrameTheme) => void;
  /**
   * One page of a cell's table, or `undefined` for a cell that shows none or is running again, a
   * runtime not yet ready, a query past the caps, or a question the host lets go unanswered. A page
   * names its table, so a page of a run before the cell's last display is told apart.
   */
  readonly queryTable: (cellName: string, query: TableQuery) => Promise<TablePage | undefined>;
  /**
   * A cell's whole table as recorded JSON text, for a record to keep, or `undefined` as for
   * `queryTable`, and for a table longer than a record keeps.
   */
  readonly exportTable: (cellName: string) => Promise<string | undefined>;
  /**
   * One level of a cell's exported value, `path` being child indices down from the export, as the
   * cell's last finished run left it, and `gone` for a cell the runtime holds no exports of. `undefined`
   * only for a runtime not yet ready, a path past the caps, or a question the host lets go unanswered,
   * as when the cell is dropped or newer questions crowd it out.
   */
  readonly inspectValue: (
    cellName: string,
    exportName: string,
    path: readonly number[]
  ) => Promise<InspectedLevel | undefined>;
  /** Last-run row-table column names, without evaluating cells or reading row property values. */
  readonly readExportColumns: (
    cellName: string,
    exportName: string
  ) => Promise<readonly string[] | undefined>;
  /**
   * What DuckDB finds of a query against empty tables of the columns each of `tables` declares,
   * without running it. `unchecked` when it isn't one the runtime checks, a newer check replaced it,
   * or the runtime isn't ready. The first check loads the SQL engine.
   */
  readonly checkSql: (
    source: string,
    tables: Readonly<Record<string, readonly ResultColumn[]>>
  ) => Promise<SqlCheckAnswer>;
  /**
   * Which of `names` webR's build of CRAN lacks, read from its index without starting R. `unchecked`
   * when the index can't be read, the names are past the caps, a newer check replaced it, or the
   * runtime isn't ready. The first check downloads the index.
   */
  readonly checkRPackages: (names: readonly string[]) => Promise<RPackageCheck>;
  /**
   * What R says about `question` in cell `cellName`, against the cell's last run. `undefined` until R
   * has run a cell, when R is busy or can't answer within `R_QUESTION_BOUND_MS`, when the runtime isn't
   * ready, or when a newer question or `signal` replaces it. Never starts R, and never holds up a run.
   */
  readonly askR: (
    cellName: string,
    question: RQuestion,
    options?: {readonly signal?: AbortSignal}
  ) => Promise<RAnswer | undefined>;
  /**
   * Redraws the current retained Matplotlib figure without evaluating its author.
   * Reset with `undefined` limits. Retired figures and cancelled queries resolve to `undefined`.
   * @throws For invalid limits, a full pending queue or a figure that cannot be redrawn.
   */
  readonly redrawChart: (
    cellName: string,
    chartId: number,
    limits: ChartLimits | undefined
  ) => Promise<ChartRedraw | undefined>;
  /**
   * The rows a reader picked from a cell's table, as their `revision`th change. The latest for each
   * cell is held until the runtime is ready, so picks made before it loads count. A cell the next run
   * doesn't hold loses its picks.
   * @throws When the picks are past their caps, which the runtime would refuse.
   */
  readonly setTableSelection: (cellName: string, rowIds: readonly string[], revision: number) => void;
  /**
   * The rows a reader picked from a cell's table as a match: every row its search and filters keep,
   * plus `includeRowIds`, minus `exceptRowIds`. Exclusion wins on overlap. Matched rows have no cap.
   * It's held as `setTableSelection`'s picks are, and each replaces the other. A query `withPicks`
   * answers which rows of its page the picks hold, and how many there are. A match the table can't
   * resolve drops to no picks, and a `table-selection` says so. Missing included IDs are pruned and
   * announced by `table-match`.
   * @throws When the match is past its caps, or the cell's table takes one pick.
   */
  readonly setTableMatch: (cellName: string, match: TableMatch, revision: number) => void;
  /**
   * Stops a cell that runs on and on, such as a Python loop that never ends, which fails it. Python
   * starts afresh, so the Python cells that ran before it run again. A cell that isn't running is left
   * as it is.
   */
  readonly stopCell: (cellName: string) => void;
  /** Forgets root cells and unreachable dependencies, including runs, controls, picks and buffered work. */
  readonly dropCells: (names: readonly string[]) => void;
  /**
   * Moves a cell the author renamed to `to` with its run, values, controls and picks, without running
   * it. The next run commits the name in the runtime. Returns whether the cell moved: a runtime that
   * isn't ready, a cell it doesn't know, or one a captured notebook import reaches stays where it was.
   */
  readonly renameCell: (from: string, to: string) => boolean;
  /** The caller removes the frame. */
  readonly dispose: () => void;
};

/**
 * How the sandbox stands apart from the app. `cookie-free-port` permits the app's host at another port
 * only when the app issues no cookies. The host checks `document.cookie` before creating each runtime.
 */
export type SandboxSeparation = 'host' | 'cookie-free-port';

/** Whether the sandbox has said it's ready, or has stayed silent past its load time. */
export type RuntimeLoad = 'loading' | 'ready' | 'unreachable';

type PickMessage = Extract<HostMessage, {readonly type: 'set-table-selection' | 'set-table-match'}>;

type RowPicksInput = Omit<Extract<PickMessage, {readonly type: 'set-table-selection'}>, 'rowIds'> & {
  readonly rowIds: readonly string[];
};

type RunManifest = {
  readonly runId: number;
  readonly names: Set<string>;
  readonly rootNames: Set<string>;
  graph?: CapturedGraph;
  readonly viewNames: Set<string>;
};

type TrackedRun = {
  readonly cells: Set<string>;
  readonly admittedCells: Set<string>;
  readonly roots: Set<string>;
  readonly graph: CapturedGraph | undefined;
  isFinished: boolean;
};

type CellRequestMessage = Extract<HostMessage, {readonly type: 'remount-views' | 'start-cells'}>;

type ChartOwner = {readonly chartId: number; readonly generation: number};

type ChartRequest = Extract<HostMessage, {readonly type: 'redraw-chart'}>;

type PendingChartRedraw = {
  readonly cellName: string;
  readonly owner: ChartOwner;
  readonly resolve: (redraw: ChartRedraw | undefined) => void;
  readonly reject: (error: Error) => void;
};

type FileChoice = Extract<ControlValue, {readonly files: readonly File[]}>;

type PendingFileChoice = {
  readonly key: string;
  revision: number;
  held: FileChoice | undefined;
};

/*
 * Constants.
 */

/**
 * Past what a notebook's own traffic reaches, so only a flood from cell code meets it. A tick runs
 * again only the cells on screen that a playing clock reaches, the rest waiting until they're back.
 * Each sends `cell-started`, `cell-finished` and at most one batch of its log a frame, and a batch more
 * every 50 ms while it logs. At 120 frames a second that's under 400 a second for each, so
 * a screen of 15 such cells sends under 6,000. Past the cap the host reads nothing more until the
 * second ends.
 */
export const MAX_MESSAGES_PER_SECOND = 8000;

/**
 * How long the runtime may load before the page says it couldn't. A frame the browser refuses, as for
 * a certificate it doesn't trust or an extension that blocks the sandbox origin, fails with no error
 * event, so silence is the only sign. It's well past a cold load on a slow phone.
 */
export const RUNTIME_LOAD_MS = 15_000;

/** The answer to a SQL check the runtime couldn't give: one it never asked, or a newer one replaced. */
const UNCHECKED_SQL: SqlCheckAnswer = {outcome: 'unchecked'};

/** The answer to an R package check the runtime couldn't give, for the same reasons. */
const UNCHECKED_R_PACKAGES: RPackageCheck = {outcome: 'unchecked'};

/** How long the editor waits for R, past which a question answers nothing rather than wait on a run. */
export const R_QUESTION_BOUND_MS = 1_000;

const NO_FILES: Readonly<Record<string, string>> = {};

/** Each message type the runtime sends, which keys the problems logged, so forged keys can't grow it. */
const RUNTIME_MESSAGE_TYPES: ReadonlySet<unknown> = new Set(
  runtimeMessageSchema.options.map(option => option.entries.type.literal)
);

const SECOND_MS = 1000;

const HTTP_PORT = '80';

const HTTPS_PORT = '443';

/** Chart work may outlive its answer, so only table queries evict their oldest question. */
const MAX_PENDING_QUERIES = 50;

const FLOOD_MESSAGE =
  "The notebook's runtime sent more messages in a second than Typerion reads, so Typerion dropped the rest.";

/*
 * Schemas.
 */

const envelopeSchema = v.looseObject({channel: v.literal(RUNTIME_CHANNEL)});

function checkHasRuntimeChannel(data: unknown): data is Record<string, unknown> {
  return typeof data === 'object' && data !== null && 'channel' in data && data.channel === RUNTIME_CHANNEL;
}

function checkHasRuntimeEventHeader(
  data: unknown
): data is Record<string, unknown> & {event: Record<string, unknown>} {
  if (!checkHasRuntimeChannel(data)) {
    return false;
  }
  const event = data.event;
  return typeof event === 'object' && event !== null && 'type' in event;
}

/**
 * Notebook code runs on the sandbox origin and can post as the runtime, so a message counts only from
 * the frame's window and origin, once its schema reads it whole, and a result only for a run and cell
 * this host sent.
 * @sideEffect Points `frame` at the runtime page and listens for its messages.
 * @throws When `sandboxOrigin` isn't an origin, or could reach the app's own storage or cookies.
 */
export function createRuntimeHost(
  frame: HTMLIFrameElement,
  sandboxOrigin: string,
  onMessage: (message: RuntimeMessage) => void,
  options: {
    readonly theme: FrameTheme;
    readonly separation?: SandboxSeparation;
    /**
     * Where pinned package archives may also be fetched, by
     * language. Absent means a language's own source only.
     */
    readonly packageStores?: PackageStores;
    /**
     * How this host reads one of the notebook's files, by the SHA-256 the run's lock pins. Every host
     * passes it, even one that only refuses: a `refused` answer's message is a finished sentence a person
     * reads, so each host says its own reason.
     */
    readonly readDataFile: (sha256: string) => Promise<FileAnswer>;
    /**
     * Told each change of the runtime's load state: `loading` at the start, `unreachable` once the
     * sandbox has stayed silent for `RUNTIME_LOAD_MS`, and `ready` each time it says so, even after
     * `unreachable`.
     */
    readonly onLoadChange?: (load: RuntimeLoad) => void;
    /** Executing frame-thread cells lost with a ready runtime, never worker-lane cells. */
    readonly onFrameLost?: (names: readonly string[]) => void;
    /**
     * A port to the shared runtime files origin for this notebook's runtime, or undefined when that
     * origin can't be reached. Absent, the runtime reads every Python and R file from its CDN and never
     * asks.
     */
    readonly openRuntimeFilesPort?: () => Promise<MessagePort | undefined>;
  }
): RuntimeHost {
  checkSandboxOrigin(sandboxOrigin, window.location.origin, options.separation ?? 'host');
  const packageStores = parsePackageStores(options.packageStores);
  const state: {
    isReady: boolean;
    isDisposed: boolean;
    manifest: RunManifest | undefined;
    nextRunId: number;
    nextGeneration: number;
    waiting: readonly HostMessage[];
    second: {startedAt: number; count: number};
    /** What the runtime is painting now, so an unchanged theme isn't sent again. */
    shownTheme: FrameTheme;
    theme: FrameTheme;
    hasOpenedRuntimeFiles: boolean;
  } = {
    isReady: false,
    isDisposed: false,
    manifest: undefined,
    nextRunId: 0,
    nextGeneration: 0,
    waiting: [],
    second: {startedAt: 0, count: 0},
    shownTheme: options.theme,
    theme: options.theme,
    hasOpenedRuntimeFiles: false
  };
  const load = watchRuntimeLoad(options.onLoadChange);
  const runs = createRunTracker();
  const frameCellsByRun = new Map<number, ReadonlySet<string>>();
  const graphs = new Map<number, CapturedGraph>();
  const forgetUntrackedGraphs = (): void => {
    for (const runId of frameCellsByRun.keys()) {
      if (!runs.checkIsInRun(runId, undefined)) {
        frameCellsByRun.delete(runId);
      }
    }
    const waitingRuns = new Set(
      state.waiting.flatMap(message => (message.type === 'run' ? [message.runId] : []))
    );
    for (const runId of graphs.keys()) {
      if (!runs.checkIsInRun(runId, undefined) && !waitingRuns.has(runId)) {
        graphs.delete(runId);
      }
    }
  };
  const queries = createTableQueries<TablePage>();
  const tableExports = createTableQueries<string>();
  const valueInspections = createTableQueries<InspectedLevel>();
  const exportColumns = createTableQueries<readonly string[]>();
  const sqlChecks = createLatestCheck(UNCHECKED_SQL);
  const rPackageChecks = createLatestCheck(UNCHECKED_R_PACKAGES);
  const rQuestions = createLatestCheck<RAnswer | undefined>(undefined);
  const generationByCell = new Map<string, number>();
  /** Each renamed cell's new name by its earlier one, for what the runtime sent before it heard. */
  const renamedTo = new Map<string, string>();
  const forgetUntrackedGenerations = (): void => {
    for (const name of generationByCell.keys()) {
      if (!runs.checkIsTracked(name)) {
        generationByCell.delete(name);
        fileChoices.drop(name);
      }
    }
  };
  /** Each cell's latest visibility, which a runtime that starts gets before any run. */
  const visibleByCell = new Map<string, boolean>();
  /** Each cell's latest picks, in either form, which a runtime that starts gets before any run. */
  const picksByCell = new Map<string, PickMessage>();
  /** How each cell's table, as it last finished, lets a reader pick, which a match must fit. */
  const selectModeByCell = new Map<string, TableSelection['mode'] | undefined>();
  /** The problems already logged, by message type and kind of problem, so a flood logs each once. */
  const loggedProblems = new Set<string>();
  const send = (message: HostMessage): void => {
    frame.contentWindow?.postMessage(message, sandboxOrigin);
  };
  const liveness = watchFrameLiveness(
    () => send({channel: RUNTIME_CHANNEL, type: 'ping'}),
    names => options.onFrameLost?.(names)
  );
  const fileChoices = createFileChoices(runs.readControls, () => state.isReady, send);
  const dataFiles = createDataFileServing(options.readDataFile, (message, transfer) => {
    frame.contentWindow?.postMessage(message, {targetOrigin: sandboxOrigin, transfer: [...transfer]});
  });
  const chartQueries = createChartQueries(state, generationByCell, send);
  const sendPicks = (message: PickMessage | RowPicksInput): void => {
    const parsed = v.safeParse(hostMessageSchema, message);
    if (!parsed.success) {
      throw new Error(`These picks can't reach the runtime: ${parsed.issues[0].message}`);
    }
    const picks = parsed.output as PickMessage;
    if (picks.revision <= (picksByCell.get(picks.cellName)?.revision ?? -1)) {
      return;
    }
    picksByCell.set(picks.cellName, picks);
    if (state.isReady) {
      send(picks);
    }
  };
  const sendTheme = (): void => {
    if (state.isReady && state.theme !== state.shownTheme) {
      state.shownTheme = state.theme;
      send({channel: RUNTIME_CHANNEL, type: 'set-theme', theme: state.theme});
    }
  };
  const checkIsWithinRate = (): boolean => {
    const now = performance.now();
    if (now - state.second.startedAt >= SECOND_MS) {
      state.second = {startedAt: now, count: 0};
    }
    state.second.count += 1;
    if (state.second.count === MAX_MESSAGES_PER_SECOND + 1) {
      onMessage({channel: RUNTIME_CHANNEL, type: 'uncaught', error: FLOOD_MESSAGE});
    }
    return state.second.count <= MAX_MESSAGES_PER_SECOND;
  };
  const checkIsExpected = (
    message: Exclude<
      RuntimeMessage,
      {
        readonly type:
          | 'pong'
          | 'table-page'
          | 'table-exported'
          | 'value-inspected'
          | 'export-columns-read'
          | 'sql-checked'
          | 'r-packages-checked'
          | 'r-answered';
      }
    >
  ): boolean => {
    if (message.type === 'ready') {
      return !state.isReady;
    }
    if (message.type === 'uncaught') {
      return true;
    }
    if (message.type === 'control-changed') {
      return checkIsHeldChange(runs, message);
    }
    return 'runId' in message ? checkIsRunResult(runs, message) : runs.checkIsTracked(message.name);
  };
  /** Everything held for a runtime that wasn't ready, sent as it is. */
  const sendHeld = (): void => {
    state.isReady = true;
    sendTheme();
    for (const [cellName, isVisible] of visibleByCell) {
      send({channel: RUNTIME_CHANNEL, type: 'set-visible', cellName, isVisible});
    }
    for (const picks of picksByCell.values()) {
      send(picks);
    }
    for (const waiting of state.waiting) {
      if (waiting.type !== 'preload-engine' || waiting.runId === state.manifest?.runId) {
        send(waiting);
      }
    }
    state.waiting = [];
    forgetUntrackedGraphs();
  };
  const forgetUntrackedResources = (): void => {
    forgetUntrackedGraphs();
    dataFiles.retain(runId => runs.checkIsInRun(runId, undefined));
    forgetUntrackedGenerations();
    liveness.retain((name, runId) => runs.checkIsInRun(runId, name));
  };
  const markRead = (message: RuntimeMessage): void => {
    chartQueries.read(message);
    if (message.type === 'ready') {
      sendHeld();
      load.markReady();
    }
    if (message.type === 'cell-started') {
      runs.startCell(message.runId, message.name);
      forgetUntrackedResources();
    }
    if (message.type === 'cell-skipped') {
      runs.skipCell(message.runId, message.name);
      forgetUntrackedResources();
    }
    if (message.type === 'cell-finished') {
      selectModeByCell.set(message.name, readSelectMode(message.display));
    }
    if (
      message.type === 'cell-finished' ||
      (message.type === 'cell-failed' && message.controls !== undefined)
    ) {
      const controls = message.controls ?? [];
      runs.setControls(message.name, controls);
      fileChoices.record(message.name, controls);
    }
  };
  const watchFrameRun = (message: RuntimeMessage): void => {
    if (message.type === 'cell-started') {
      if (frameCellsByRun.get(message.runId)?.has(message.name)) {
        liveness.start(message.name, message.runId);
      }
      return;
    }
    if (
      message.type === 'cell-finished' ||
      message.type === 'cell-failed' ||
      message.type === 'cell-skipped'
    ) {
      liveness.end(message.name, message.runId);
    }
  };
  const checkIsCurrentControlBinding = (message: Record<string, unknown>, name: string): boolean => {
    const value = message.value;
    if (typeof value !== 'object' || value === null || !('bindingId' in value)) {
      return true;
    }
    const control = runs
      .readControls(name)
      ?.find(candidate => 'controlId' in message && candidate.id === message.controlId);
    return control?.kind === 'chartPick' && control.bindingId === value.bindingId;
  };
  const checkIsCurrentControlHeader = (
    data: Record<string, unknown>,
    message: Record<string, unknown>
  ): boolean => {
    if (
      typeof message.name !== 'string' ||
      !('generation' in data) ||
      data.generation !== generationByCell.get(message.name) ||
      !runs.checkIsTracked(message.name)
    ) {
      return false;
    }
    return checkIsCurrentControlBinding(message, message.name);
  };
  const checkIsCurrentResultHeader = (message: Record<string, unknown>): boolean => {
    return (
      typeof message.runId === 'number' &&
      typeof message.name === 'string' &&
      runs.checkIsInRun(message.runId, message.name)
    );
  };
  /** Reject stale headers before inspecting the potentially large message body. */
  const checkIsAdmittedHeader = (data: unknown): boolean => {
    if (!checkHasRuntimeEventHeader(data)) {
      return true;
    }
    const message = data.event;
    if (message.type === 'cell-finished' || message.type === 'cell-failed') {
      if (!checkIsCurrentResultHeader(message)) {
        return false;
      }
    } else if (message.type === 'control-changed' && !checkIsCurrentControlHeader(data, message)) {
      return false;
    }
    return admitPickMessage(data);
  };
  const askTable = <Answer>(
    pending: {
      readonly ask: (cellName: string) => {
        readonly requestId: number;
        readonly answer: Promise<Answer | undefined>;
      };
    },
    message: Extract<HostMessage, {type: 'query-table' | 'export-table' | 'inspect-value' | 'export-columns'}>
  ): Promise<Answer | undefined> => {
    // The runtime refuses a question past its caps, which would never be answered.
    if (!state.isReady || !v.is(hostMessageSchema, message)) {
      return Promise.resolve(undefined);
    }
    const {requestId, answer} = pending.ask(message.cellName);
    send({...message, requestId});
    return answer;
  };
  const takeValueAnswer = (message: EnvelopeEvent): boolean => {
    if (message.type === 'value-inspected') {
      valueInspections.answer(message.requestId, message.level);
      return true;
    }
    if (message.type === 'export-columns-read') {
      exportColumns.answer(message.requestId, message.columns);
      return true;
    }
    return false;
  };
  /**
   * Whether `message` answers a question the host asked, which it hands to that question.
   * @sideEffect Settles the question `message` answers.
   */
  const takeAnswer = (message: EnvelopeEvent): message is AnswerEvent => {
    if (message.type === 'pong') {
      liveness.answer();
      return true;
    }
    if (message.type === 'chart-redrawn') {
      chartQueries.answer(message);
      return true;
    }
    if (message.type === 'table-page') {
      queries.answer(message.requestId, message.page);
      return true;
    }
    if (message.type === 'table-exported') {
      tableExports.answer(message.requestId, message.json);
      return true;
    }
    if (takeValueAnswer(message)) {
      return true;
    }
    if (message.type === 'sql-checked') {
      sqlChecks.answer(message.requestId, message.answer);
      return true;
    }
    if (message.type === 'r-packages-checked') {
      rPackageChecks.answer(message.requestId, message.answer);
      return true;
    }
    if (message.type === 'r-answered') {
      rQuestions.answer(message.requestId, message.answer);
      return true;
    }
    return false;
  };
  const readFrameMessage = (event: MessageEvent): v.InferOutput<typeof runtimeEnvelopeSchema> | undefined => {
    // The rate is checked before the message's data is read, which is where a huge one costs.
    if (!checkIsFromFrame(event, frame, sandboxOrigin) || !checkIsWithinRate()) {
      return undefined;
    }
    readRenamedMessage(event.data, renamedTo, generationByCell);
    if (!checkIsAdmittedHeader(event.data)) {
      return undefined;
    }
    return readRuntimeMessage(event.data, loggedProblems);
  };
  const finishCompletion = (message: RuntimeMessage, completion: RunCompletion | undefined): boolean => {
    if (message.type !== 'run-finished') {
      return true;
    }
    if (completion === undefined || !runs.checkCompletion(completion)) {
      return false;
    }
    runs.finish(message.runId, completion);
    forgetUntrackedResources();
    return true;
  };
  const receiveEvent = (
    message: Exclude<RuntimeMessage, AnswerEvent>,
    completion: RunCompletion | undefined
  ): void => {
    if (!checkIsExpected(message) || !finishCompletion(message, completion)) {
      return;
    }
    markRead(message);
    watchFrameRun(message);
    onMessage(message);
  };
  const receiveEnvelope = (envelope: v.InferOutput<typeof runtimeEnvelopeSchema>): void => {
    if (checkIsRetiredCellMessage(envelope, generationByCell)) {
      return;
    }
    const {event: message} = envelope;
    if (message.type === 'read-data-file') {
      void dataFiles.serve(message);
      return;
    }
    if (message.type === 'request-runtime-files') {
      // Notebook code shares the runtime's origin and can ask too, so only the first ask gets a port.
      const openPort = state.hasOpenedRuntimeFiles ? undefined : options.openRuntimeFilesPort;
      state.hasOpenedRuntimeFiles = true;
      void answerRuntimeFiles(frame, sandboxOrigin, openPort, () => state.isDisposed);
      return;
    }
    if (message.type === 'runtime-file-fallback') {
      console.warn(
        `${message.key} came from its CDN, since the runtime files origin failed: ${message.reason}`
      );
      return;
    }
    if (!takeAnswer(message)) {
      receiveEvent(message, envelope.completion);
    }
  };
  const handleMessage = (event: MessageEvent): void => {
    const envelope = readFrameMessage(event);
    if (envelope !== undefined) {
      receiveEnvelope(envelope);
    }
  };
  const bindRunGenerations = (names: ReadonlySet<string>): {name: string; generation: number}[] =>
    [...names].map(name => {
      const known = generationByCell.get(name);
      if (known !== undefined) {
        return {name, generation: known};
      }
      const generation = state.nextGeneration;
      state.nextGeneration += 1;
      generationByCell.set(name, generation);
      renamedTo.delete(name);
      return {name, generation};
    });
  const trackRun = (runId: number, names: Set<string>, graph: CapturedGraph | undefined): void => {
    for (const cellName of picksByCell.keys()) {
      if (!names.has(cellName)) {
        picksByCell.delete(cellName);
      }
    }
    runs.track(runId, [...names], graph);
    if (graph !== undefined) {
      graphs.set(runId, graph);
    }
    forgetUntrackedResources();
  };
  const admitRun = (
    cells: readonly RunCell[],
    runCells: RunCell[],
    graph: CapturedGraph | undefined,
    rootNames: Set<string>,
    heldCells: string[] | undefined,
    execute: string[] | undefined,
    packages: Record<string, string>,
    files: Readonly<Record<string, string>>
  ): number => {
    let names = rootNames;
    let executableCells: readonly RunCell[] = runCells;
    let dependencies: RunDependencies | undefined;
    if (graph !== undefined) {
      names = new Set(graph.names);
      executableCells = graph.cells;
      dependencies = graph.dependencies;
    }
    for (const cell of executableCells) {
      fileChoices.seed(cell.name, cell.restoreControls ?? []);
    }
    const runId = state.nextRunId;
    state.nextRunId += 1;
    chartQueries.reset();
    const cellGenerations = bindRunGenerations(names);
    trackRun(runId, names, graph);
    frameCellsByRun.set(
      runId,
      new Set(
        executableCells.filter(cell => !('language' in cell) && !('kind' in cell)).map(cell => cell.name)
      )
    );
    dataFiles.track(runId, files);
    const message: HostMessage = {
      channel: RUNTIME_CHANNEL,
      type: 'run',
      runId,
      cells: runCells,
      cellGenerations,
      heldCells,
      execute,
      dependencies,
      moduleUrlByPackage: packages,
      packageStores,
      files
    };
    state.manifest = {
      runId,
      names,
      rootNames,
      graph,
      viewNames: readRootViewNames(cells, rootNames, graph)
    };
    if (state.isReady) {
      send(message);
    } else {
      state.waiting = [...state.waiting, message];
    }
    return runId;
  };
  const retainGraphs = (dropped: Set<string>): Map<number, CapturedGraph> => {
    for (const name of dropped) {
      if ([...graphs.values()].some(graph => graph.names.has(name) && !graph.rootNames.has(name))) {
        throw new Error(`cell:${name} is an internal dependency and cannot be dropped directly.`);
      }
    }
    return new Map(
      [...graphs].map(([runId, graph]) => [
        runId,
        retainCapturedGraph(graph, new Set([...graph.rootNames].filter(name => !dropped.has(name))))
      ])
    );
  };
  const prunePrivateCells = (
    dropped: Set<string>,
    retainedGraphs: ReadonlyMap<number, CapturedGraph>
  ): void => {
    const retainedNames = new Set([...retainedGraphs.values()].flatMap(graph => [...graph.names]));
    for (const graph of graphs.values()) {
      for (const name of graph.names) {
        if (!graph.rootNames.has(name) && !retainedNames.has(name)) {
          dropped.add(name);
        }
      }
    }
    for (const [runId, graph] of retainedGraphs) {
      graphs.set(runId, graph);
      runs.retainRunCells(runId, graph.names);
    }
    if (state.manifest?.graph !== undefined) {
      state.manifest.graph = retainedGraphs.get(state.manifest.runId);
    }
  };
  const retainQueuedWork = (
    dropped: ReadonlySet<string>,
    retainedGraphs: ReadonlyMap<number, CapturedGraph>,
    queuedDependencies: ReadonlyMap<number, v.InferOutput<typeof capturedGraphSchema>>
  ): void => {
    state.waiting = state.waiting.map(message => {
      if (message.type === 'remount-views' || message.type === 'start-cells') {
        return {
          ...message,
          cellGenerations: message.cellGenerations.filter(cell => !dropped.has(cell.name))
        };
      }
      if (message.type !== 'run') {
        return message;
      }
      const graph = retainedGraphs.get(message.runId);
      return {
        ...message,
        cells:
          graph === undefined ? message.cells.filter(cell => !dropped.has(cell.name)) : [...graph.rootCells],
        dependencies: graph === undefined ? message.dependencies : queuedDependencies.get(message.runId),
        heldCells: message.heldCells?.filter(name => !dropped.has(name)),
        execute: message.execute?.filter(name => !dropped.has(name)),
        cellGenerations: message.cellGenerations.filter(
          cell => graph?.names.has(cell.name) ?? !dropped.has(cell.name)
        )
      };
    });
  };
  /** A ready runtime moves a cell it knows to a free name, unless a captured notebook import reaches it. */
  const checkCanRename = (from: string, to: string): boolean =>
    state.isReady &&
    !state.isDisposed &&
    generationByCell.has(from) &&
    !generationByCell.has(to) &&
    ![...graphs.values()].some(graph => graph.names.has(from));
  /** @sideEffect Keeps a renamed cell's latest picks, which a runtime that starts gets, by its new name. */
  const movePicks = (from: string, to: string): void => {
    const picks = picksByCell.get(from);
    picksByCell.delete(from);
    if (picks !== undefined) {
      picksByCell.set(to, {...picks, cellName: to});
    }
  };
  /** @sideEffect Moves every record the host keeps of `from` to `to`. */
  const moveHostRecords = (from: string, to: string): void => {
    runs.renameCell(from, to);
    for (const [runId, names] of frameCellsByRun) {
      frameCellsByRun.set(runId, new Set([...names].map(name => (name === from ? to : name))));
    }
    movePicks(from, to);
    const {manifest} = state;
    if (manifest !== undefined) {
      for (const names of [manifest.names, manifest.rootNames, manifest.viewNames]) {
        moveMember(names, from, to);
      }
    }
    moveRecord(generationByCell, from, to);
    moveRecord(visibleByCell, from, to);
    moveRecord(selectModeByCell, from, to);
    fileChoices.rename(from, to);
    chartQueries.rename(from, to);
    followRename(from, to);
  };
  /** @sideEffect Points every earlier name of the cell, and `from`, at `to`. */
  const followRename = (from: string, to: string): void => {
    for (const [earlier, renamed] of renamedTo) {
      renamedTo.set(earlier, renamed === from ? to : renamed);
    }
    renamedTo.set(from, to);
    renamedTo.delete(to);
  };
  // Listening starts before the frame loads, so the runtime's `ready` is never missed.
  window.addEventListener('message', handleMessage);
  frame.setAttribute('sandbox', FRAME_SANDBOX);
  frame.src = computeFrameUrl('runtime', sandboxOrigin, {
    appOrigin: window.location.origin,
    theme: options.theme,
    runtimeFiles: options.openRuntimeFilesPort === undefined ? 'cdn' : 'shared'
  });

  return {
    readRetainedRunIds: runs.readRetainedRunIds,
    run: (cells, moduleUrlByPackage = new Map(), options) => {
      if (cells.length > MAX_DROP_CELLS) {
        throw new Error(`A run holds at most ${MAX_DROP_CELLS} cells.`);
      }
      const requestedDependencies = options?.dependencies;
      const capturedCells = requestedDependencies === undefined ? cells : readCapturedCells(cells);
      const rootNames = new Set(capturedCells.map(cell => cell.name));
      const heldCells = readRunCellNames(options?.heldCells, rootNames, 'hold');
      const execute = readRunCellNames(options?.execute, rootNames, 'execute');
      const packages = checkModuleUrls(moduleUrlByPackage);
      const runCells =
        requestedDependencies === undefined ? capturedCells.map(readRunCell) : [...capturedCells];
      const graph = readCapturedGraph(runCells, requestedDependencies, packages, heldCells);
      const files = readRunFiles(options?.files);
      return admitRun(capturedCells, runCells, graph, rootNames, heldCells, execute, packages, files);
    },
    preloadEngine: language => {
      const runId = state.manifest?.runId;
      if (state.isDisposed || runId === undefined) {
        return;
      }
      const message: HostMessage = {channel: RUNTIME_CHANNEL, type: 'preload-engine', runId, language};
      if (state.isReady) {
        send(message);
      } else if (
        !state.waiting.some(
          waiting =>
            waiting.type === 'preload-engine' && waiting.runId === runId && waiting.language === language
        )
      ) {
        state.waiting = [...state.waiting, message];
      }
    },
    startCells: names => {
      const message = prepareCellRequest(names, state, generationByCell, 'start-cells');
      if (message === undefined) {
        return;
      }
      if (state.isReady) {
        send(message);
      } else {
        state.waiting = [...state.waiting, message];
      }
    },
    remountViews: names => {
      const message = prepareCellRequest(names, state, generationByCell, 'remount-views');
      if (message === undefined) {
        return;
      }
      if (state.isReady) {
        send(message);
      } else {
        state.waiting = [...state.waiting, message];
      }
    },
    setControl: (cellName, controlId, value) => {
      if (typeof value === 'object' && 'files' in value) {
        fileChoices.move(cellName, controlId, value);
        return;
      }
      if (state.isReady) {
        send({channel: RUNTIME_CHANNEL, type: 'set-control', cellName, controlId, value});
      }
    },
    tick: deltaMs => {
      if (state.isReady && Number.isFinite(deltaMs) && deltaMs > 0) {
        send({channel: RUNTIME_CHANNEL, type: 'tick', deltaMs: Math.min(deltaMs, MAX_TICK_MS)});
      }
    },
    setVisible: (cellName, isVisible) => {
      visibleByCell.set(cellName, isVisible);
      if (state.isReady) {
        send({channel: RUNTIME_CHANNEL, type: 'set-visible', cellName, isVisible});
      }
    },
    setTheme: theme => {
      state.theme = theme;
      sendTheme();
    },
    stopCell: cellName => {
      chartQueries.cancelCell(cellName);
      if (state.isReady) {
        send({channel: RUNTIME_CHANNEL, type: 'stop-cell', cellName});
      }
    },
    dropCells: names => {
      const parsed = v.safeParse(hostMessageSchema, {channel: RUNTIME_CHANNEL, type: 'drop-cells', names});
      if (!parsed.success || parsed.output.type !== 'drop-cells') {
        throw new Error(`These cells can't be dropped: ${parsed.issues?.[0]?.message ?? 'Invalid names.'}`);
      }
      const dropped = new Set(parsed.output.names);
      if (dropped.size === 0) {
        return;
      }
      const retainedGraphs = retainGraphs(dropped);
      const queuedDependencies = new Map(
        state.waiting.flatMap(message => {
          if (message.type !== 'run') {
            return [];
          }
          const graph = retainedGraphs.get(message.runId);
          if (graph === undefined) {
            return [];
          }
          return [[message.runId, v.parse(capturedGraphSchema, graph.dependencies)] as const];
        })
      );
      prunePrivateCells(dropped, retainedGraphs);
      runs.dropCells(dropped);
      queries.dropCells(dropped);
      tableExports.dropCells(dropped);
      valueInspections.dropCells(dropped);
      exportColumns.dropCells(dropped);
      chartQueries.dropCells(dropped);
      for (const name of dropped) {
        state.manifest?.names.delete(name);
        state.manifest?.rootNames.delete(name);
        state.manifest?.viewNames.delete(name);
        generationByCell.delete(name);
        fileChoices.drop(name);
        visibleByCell.delete(name);
        picksByCell.delete(name);
        selectModeByCell.delete(name);
      }
      retainQueuedWork(dropped, retainedGraphs, queuedDependencies);
      forgetUntrackedResources();
      if (state.isReady) {
        const retired = [...dropped];
        for (let offset = 0; offset < retired.length; offset += MAX_DROP_CELLS) {
          send({
            channel: RUNTIME_CHANNEL,
            type: 'drop-cells',
            names: retired.slice(offset, offset + MAX_DROP_CELLS)
          });
        }
      }
    },
    renameCell: (from, to) => {
      const message: HostMessage = {channel: RUNTIME_CHANNEL, type: 'rename-cell', from, to};
      if (!checkCanRename(from, to) || !v.is(hostMessageSchema, message)) {
        return false;
      }
      moveHostRecords(from, to);
      send(message);
      return true;
    },
    queryTable: (cellName, query) =>
      askTable(queries, {channel: RUNTIME_CHANNEL, type: 'query-table', requestId: 0, cellName, query}),
    exportTable: cellName =>
      askTable(tableExports, {channel: RUNTIME_CHANNEL, type: 'export-table', requestId: 0, cellName}),
    inspectValue: (cellName, exportName, path) =>
      askTable(valueInspections, {
        channel: RUNTIME_CHANNEL,
        type: 'inspect-value',
        requestId: 0,
        cellName,
        exportName,
        path
      }),
    readExportColumns: (cellName, exportName) =>
      askTable(exportColumns, {
        channel: RUNTIME_CHANNEL,
        type: 'export-columns',
        requestId: 0,
        cellName,
        exportName
      }),
    checkSql: (source, tables) => {
      const isAskable = v.is(hostMessageSchema, {
        channel: RUNTIME_CHANNEL,
        type: 'check-sql',
        requestId: 0,
        source,
        tables
      });
      if (!state.isReady || state.isDisposed || !isAskable) {
        return Promise.resolve(UNCHECKED_SQL);
      }
      const {requestId, answer} = sqlChecks.ask();
      send({channel: RUNTIME_CHANNEL, type: 'check-sql', requestId, source, tables});
      return answer;
    },
    checkRPackages: names => {
      const isAskable = v.is(hostMessageSchema, {
        channel: RUNTIME_CHANNEL,
        type: 'check-r-packages',
        requestId: 0,
        names
      });
      if (!state.isReady || state.isDisposed || !isAskable) {
        return Promise.resolve(UNCHECKED_R_PACKAGES);
      }
      const {requestId, answer} = rPackageChecks.ask();
      send({channel: RUNTIME_CHANNEL, type: 'check-r-packages', requestId, names});
      return answer;
    },
    askR: (cellName, question, options = {}) => {
      const isAskable = v.is(hostMessageSchema, {
        channel: RUNTIME_CHANNEL,
        type: 'ask-r',
        requestId: 0,
        cellName,
        question
      });
      if (!state.isReady || state.isDisposed || !isAskable || options.signal?.aborted === true) {
        return Promise.resolve(undefined);
      }
      const {requestId, answer} = rQuestions.ask();
      const letGo = (): void => rQuestions.answer(requestId, undefined);
      const timer = setTimeout(letGo, R_QUESTION_BOUND_MS);
      options.signal?.addEventListener('abort', letGo, {once: true});
      send({channel: RUNTIME_CHANNEL, type: 'ask-r', requestId, cellName, question});
      return answer.finally(() => {
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', letGo);
      });
    },
    setTableSelection: (cellName, rowIds, revision) =>
      sendPicks({
        channel: RUNTIME_CHANNEL,
        type: 'set-table-selection',
        cellName,
        rowIds,
        revision
      }),
    setTableMatch: (cellName, match, revision) => {
      if (selectModeByCell.get(cellName) === 'one') {
        throw new Error(
          `cell:${cellName}'s table takes one pick, so it can't take every row a filter keeps. Pick its row with \`setTableSelection\`.`
        );
      }
      sendPicks({
        channel: RUNTIME_CHANNEL,
        type: 'set-table-match',
        cellName,
        match,
        revision
      });
    },
    dispose: () => {
      load.stop();
      liveness.stop();
      chartQueries.dispose();
      state.isDisposed = true;
      state.manifest = undefined;
      state.waiting = [];
      graphs.clear();
      fileChoices.clear();
      dataFiles.dispose();
      window.removeEventListener('message', handleMessage);
      queries.letGoAll();
      tableExports.letGoAll();
      valueInspections.letGoAll();
      exportColumns.letGoAll();
      sqlChecks.letGo();
      rPackageChecks.letGo();
      rQuestions.letGo();
    },
    redrawChart: chartQueries.redrawChart
  };
}

/*
 * Helpers.
 */

/**
 * Reports `loading` now, `unreachable` once `RUNTIME_LOAD_MS` passes in silence, and `ready` each time
 * the sandbox says so, each change once.
 * @sideEffect Starts a timer, which `stop` clears, and calls `onLoadChange`.
 */
function watchRuntimeLoad(onLoadChange: ((load: RuntimeLoad) => void) | undefined): {
  readonly markReady: () => void;
  readonly stop: () => void;
} {
  const current: {load: RuntimeLoad} = {load: 'loading'};
  const change = (next: RuntimeLoad): void => {
    if (current.load === next) {
      return;
    }
    current.load = next;
    onLoadChange?.(next);
  };
  onLoadChange?.('loading');
  const timer = setTimeout(() => change('unreachable'), RUNTIME_LOAD_MS);
  return {
    markReady: () => {
      clearTimeout(timer);
      change('ready');
    },
    stop: () => clearTimeout(timer)
  };
}

/**
 * A separate host keeps notebook code away from the app's storage and cookies. `cookie-free-port`
 * allows the same host at a different port only while the app has no readable cookies and its server
 * issues none. Parent and child hosts still share domain cookies, so neither mode accepts them.
 * @sideEffect Reads the app's cookies when sharing its host.
 * @throws When the origins share storage or cookies, or `sandboxOrigin` isn't an origin.
 */
export function checkSandboxOrigin(
  sandboxOrigin: string,
  appOrigin: string,
  separation: SandboxSeparation = 'host'
): void {
  const sandboxHost = URL.parse(sandboxOrigin)?.hostname;
  if (sandboxHost === undefined || URL.parse(sandboxOrigin)?.origin !== sandboxOrigin) {
    throw new Error(
      `The sandbox origin must be an origin, such as http://sandbox.localhost:5174, not "${sandboxOrigin}".`
    );
  }
  if (sandboxOrigin === new URL(appOrigin).origin) {
    throw new Error(
      `The sandbox at ${sandboxOrigin} is the app’s own origin, so a cell could reach the app’s storage. Serve it from an origin of its own.`
    );
  }
  const appUrl = new URL(appOrigin);
  const appHost = appUrl.hostname;
  // A scheme change alone does not give the sandbox a port of its own.
  const isSamePort = readPort(new URL(sandboxOrigin)) === readPort(appUrl);
  const isHostRefused = sandboxHost === appHost && (separation !== 'cookie-free-port' || isSamePort);
  const isShared =
    isHostRefused || sandboxHost.endsWith(`.${appHost}`) || appHost.endsWith(`.${sandboxHost}`);
  if (isShared) {
    throw new Error(
      `The sandbox at ${sandboxOrigin} shares the app’s host, ${appHost}, so a cell could reach the app’s storage or cookies. Serve it from a host of its own.`
    );
  }
  if (sandboxHost === appHost && separation === 'cookie-free-port' && document.cookie !== '') {
    throw new Error(
      `The app has cookies on ${appHost}. Remove all cookies for ${appHost} before using cookie-free-port sandbox isolation, or serve the sandbox from a host of its own.`
    );
  }
}

/** Private view ownership never grants a host permission to remount it as an authored root. */
function readRootViewNames(
  cells: readonly RunCell[],
  rootNames: ReadonlySet<string>,
  graph: CapturedGraph | undefined
): Set<string> {
  if (graph === undefined) {
    return new Set(cells.filter(checkOwnsViewFrame).map(cell => cell.name));
  }
  return new Set([...graph.viewNames].filter(name => rootNames.has(name)));
}

/** @throws When `files` isn't a lock's `[data]` table, in the lock's own words. */
function readRunFiles(files: Readonly<Record<string, string>> | undefined): Readonly<Record<string, string>> {
  if (files === undefined) {
    return NO_FILES;
  }
  const parsed = v.safeParse(notebookDataPinsSchema, files);
  if (!parsed.success) {
    throw new Error(`The run's files can't be read: ${parsed.issues[0].message}`);
  }
  return parsed.output;
}

function readRunCell(cell: RunCell): RunCell {
  if (cell.restoreControls === undefined) {
    return cell;
  }
  const parsed = v.safeParse(controlSnapshotsSchema, cell.restoreControls);
  if (!parsed.success) {
    throw new Error(`cell:${cell.name}'s controls can't be restored: ${parsed.issues[0].message}`);
  }
  return {...cell, restoreControls: parsed.output};
}

/** Captures root properties before validation can read an accessor more than once. */
function readCapturedCells(cells: readonly RunCell[]): RunCell[] {
  const parsed = v.safeParse(
    runCellsSchema,
    cells.map(cell => ({...cell}))
  );
  if (!parsed.success) {
    throw new Error(`The captured dependencies can't run: ${describeIssue(parsed.issues[0])}`);
  }
  return parsed.output;
}

/** Refuses the complete captured graph before a run changes any host state. */
function readCapturedGraph(
  cells: readonly RunCell[],
  dependencies: RunDependencies | undefined,
  packages: Readonly<Record<string, string>>,
  heldCells: readonly string[] | undefined
): CapturedGraph | undefined {
  if (dependencies === undefined) {
    return undefined;
  }
  const parsed = v.safeParse(capturedGraphSchema, dependencies);
  if (!parsed.success) {
    throw new Error(`The captured dependencies can't run: ${describeIssue(parsed.issues[0])}`);
  }
  const names = new Set(cells.map(cell => cell.name));
  if (
    names.size !== cells.length ||
    !checkRunNames(names, parsed.output) ||
    !checkRunBindings(names, parsed.output, heldCells)
  ) {
    throw new Error(
      "The captured dependencies can't run: Every run cell and held cell belongs to the complete manifest."
    );
  }
  return prepareCapturedGraph(cells, parsed.output, packages);
}

/** Refuses hold and execution selections before any run, incarnation or query state changes. */
function readRunCellNames(
  selected: readonly string[] | undefined,
  names: ReadonlySet<string>,
  operation: 'hold' | 'execute'
): string[] | undefined {
  if (selected === undefined) {
    return undefined;
  }
  const parsed = v.safeParse(cellNamesSchema, selected);
  if (!parsed.success) {
    throw new Error(`A run can ${operation} at most ${MAX_DROP_CELLS} valid cell names.`);
  }
  const unknown = parsed.output.find(name => !names.has(name));
  if (unknown !== undefined) {
    throw new Error(`cell:${unknown} isn't in the complete notebook.`);
  }
  return parsed.output;
}

/** Refuses unusable requests before binding names or sending any work. */
function prepareCellRequest(
  names: readonly string[],
  state: {readonly isDisposed: boolean; readonly manifest: RunManifest | undefined},
  generationByCell: ReadonlyMap<string, number>,
  kind: CellRequestMessage['type']
): CellRequestMessage | undefined {
  if (!Array.isArray(names) || names.length > MAX_DROP_CELLS) {
    const operation = kind === 'start-cells' ? 'cell start' : 'view remount';
    throw new Error(`A ${operation} names at most ${MAX_DROP_CELLS} cells.`);
  }
  if (names.length === 0) {
    return undefined;
  }
  if (state.isDisposed) {
    const operation = kind === 'start-cells' ? 'start cells' : 'remount views';
    throw new Error(`A disposed host can't ${operation}.`);
  }
  return bindCellRequest(names, state.manifest, generationByCell, kind);
}

/** Binds all validated targets to one current manifest, or refuses the whole request. */
function bindCellRequest(
  names: readonly string[],
  manifest: RunManifest | undefined,
  generationByCell: ReadonlyMap<string, number>,
  kind: CellRequestMessage['type']
): CellRequestMessage {
  if (manifest === undefined) {
    const operation = kind === 'start-cells' ? 'starting its cells' : 'remounting its views';
    throw new Error(`Run a complete notebook before ${operation}.`);
  }
  const cellGenerations = Array.from(new Set(names), name => ({
    name,
    generation: generationByCell.get(name) ?? 0
  }));
  const parsed = v.safeParse(hostMessageSchema, {
    channel: RUNTIME_CHANNEL,
    type: kind,
    runId: manifest.runId,
    cellGenerations
  });
  if (!parsed.success) {
    const operation = kind === 'start-cells' ? "cells can't be started" : "views can't be remounted";
    throw new Error(`These ${operation}: ${parsed.issues[0].message}`);
  }
  const allowed = kind === 'start-cells' ? manifest.rootNames : manifest.viewNames;
  const unknown = cellGenerations.find(cell => !allowed.has(cell.name) || !generationByCell.has(cell.name));
  if (unknown !== undefined) {
    const owner = kind === 'start-cells' ? 'cell' : 'view';
    throw new Error(`cell:${unknown.name} isn't a ${owner} in the current notebook.`);
  }
  return parsed.output as CellRequestMessage;
}

/** An issue's message, led by the backticked path to the entry it is about when it has one. */
function describeIssue(issue: v.BaseIssue<unknown>): string {
  const path = v.getDotPath(issue);
  return path === undefined ? issue.message : `\`${path}\` ${issue.message}`;
}

/** The port `url` names, or its scheme's own. */
function readPort(url: URL): string {
  if (url.port !== '') {
    return url.port;
  }
  return url.protocol === 'https:' ? HTTPS_PORT : HTTP_PORT;
}

function readSelectMode(display: DisplayValue | undefined): TableSelection['mode'] | undefined {
  return display?.kind === 'table' ? display.selection?.mode : undefined;
}

/**
 * The runtime drops a run it can't read, so a module URL it would refuse throws here instead.
 * @throws When a URL isn't on the package CDN, or the map is past its cap.
 */
function checkModuleUrls(moduleUrlByPackage: ReadonlyMap<string, string>): Record<string, string> {
  const parsed = v.safeParse(moduleUrlByPackageSchema, Object.fromEntries(moduleUrlByPackage));
  if (!parsed.success) {
    throw new Error(`The run's package modules can't load: ${parsed.issues[0].message}`);
  }
  return parsed.output;
}

/**
 * A message a script made up, as `dispatchEvent` can, or from any other window or origin, isn't the frame's.
 */
function checkIsFromFrame(event: MessageEvent, frame: HTMLIFrameElement, sandboxOrigin: string): boolean {
  return event.isTrusted && event.origin === sandboxOrigin && event.source === frame.contentWindow;
}

/**
 * A message on another channel is someone else's, and is ignored. A rejected one on Typerion's is
 * dropped, never read as a result, since cell code could have forged it to stand for another cell's.
 * It's logged once for each message type and kind of problem, which are few, whatever fields a forger
 * makes up.
 * @sideEffect Logs a rejected message with `console.error`, and writes `loggedProblems`.
 */
function readRuntimeMessage(
  data: unknown,
  loggedProblems: Set<string>
): v.InferOutput<typeof runtimeEnvelopeSchema> | undefined {
  if (!v.is(envelopeSchema, data)) {
    return undefined;
  }
  const parsed = v.safeParse(runtimeEnvelopeSchema, data);
  if (parsed.success) {
    return parsed.output;
  }
  const messageType = readMessageType(data.event);
  const problem = `${messageType} ${parsed.issues[0].type}`;
  if (!loggedProblems.has(problem)) {
    loggedProblems.add(problem);
    console.error(
      `The notebook's runtime sent a ${messageType} message this page can't read: one of its ${parsed.issues[0].type} checks failed.`
    );
  }
  return undefined;
}

/**
 * Answers a request for runtime files: a port when the host has one, else none, so the runtime never
 * waits on an answer that won't come. A host disposed meanwhile closes the port instead.
 * @sideEffect Opens a port through `openPort`, and posts it to the frame or closes it.
 */
async function answerRuntimeFiles(
  frame: HTMLIFrameElement,
  sandboxOrigin: string,
  openPort: (() => Promise<MessagePort | undefined>) | undefined,
  checkIsDisposed: () => boolean
): Promise<void> {
  const port = await openPort?.();
  if (checkIsDisposed()) {
    port?.close();
    return;
  }
  const answer = computeRuntimeFilesAnswer(port);
  const transfer = port === undefined ? [] : [port];
  frame.contentWindow?.postMessage(answer, {targetOrigin: sandboxOrigin, transfer});
}

function computeRuntimeFilesAnswer(
  port: MessagePort | undefined
): Extract<HostMessage, {readonly type: 'runtime-files'}> {
  if (port === undefined) {
    return {channel: RUNTIME_CHANNEL, type: 'runtime-files'};
  }
  return {channel: RUNTIME_CHANNEL, type: 'runtime-files', port};
}

/**
 * A message the runtime sent by a cell's earlier name before it heard of the rename, by its new name.
 * @sideEffect Rewrites the message's `name`.
 */
function readRenamedMessage(
  data: unknown,
  renamedTo: ReadonlyMap<string, string>,
  generationByCell: ReadonlyMap<string, number>
): void {
  if (renamedTo.size === 0 || !checkHasRuntimeEventHeader(data)) {
    return;
  }
  const {event} = data;
  const name = event.name;
  if (typeof name !== 'string' || generationByCell.has(name)) {
    return;
  }
  const renamed = renamedTo.get(name);
  if (renamed !== undefined) {
    event.name = renamed;
  }
}

/** Run results use run membership. Other cell output keeps its producer's incarnation. */
function checkIsRetiredCellMessage(
  {event, generation}: v.InferOutput<typeof runtimeEnvelopeSchema>,
  generationByCell: ReadonlyMap<string, number>
): boolean {
  return 'name' in event && !('runId' in event) && generation !== generationByCell.get(event.name);
}

function readMessageType(event: unknown): string {
  if (event === null || typeof event !== 'object') {
    return 'unknown';
  }
  const type: unknown = Reflect.get(event, 'type');
  return RUNTIME_MESSAGE_TYPES.has(type) ? String(type) : 'unknown';
}

/** A change to a control the cell last drew, to a value that control could hold. */
function checkIsHeldChange(
  runs: ReturnType<typeof createRunTracker>,
  message: Extract<RuntimeMessage, {readonly type: 'control-changed'}>
): boolean {
  const descriptor = runs.readControls(message.name)?.find(control => control.id === message.controlId);
  return descriptor !== undefined && checkIsControlValue(descriptor, message.value);
}

/** A result for a run the host tracks, and a cell in it, drawing no control at a value it can't hold. */
function checkIsRunResult(
  runs: ReturnType<typeof createRunTracker>,
  message: Extract<RuntimeMessage, {readonly runId: number}>
): boolean {
  if (message.type === 'run-finished') {
    return runs.checkIsInRun(message.runId, undefined);
  }
  let isHeld = true;
  if (
    message.type === 'cell-finished' ||
    (message.type === 'cell-failed' && message.controls !== undefined)
  ) {
    isHeld = findUnheldControl(message.controls ?? []) === undefined;
  }
  return isHeld && runs.checkIsInRun(message.runId, message.name);
}

/** Keeps only current field identities and their latest unacknowledged reader move. */
function createFileChoices(
  readControls: ReturnType<typeof createRunTracker>['readControls'],
  checkIsReady: () => boolean,
  send: (message: HostMessage) => void
) {
  const byCell = new Map<string, Map<number, PendingFileChoice>>();
  return {
    drop: (cellName: string): void => {
      byCell.delete(cellName);
    },
    rename: (from: string, to: string): void => {
      moveRecord(byCell, from, to);
    },
    clear: (): void => {
      byCell.clear();
    },
    seed: (cellName: string, snapshots: readonly ControlSnapshot[]): void => {
      for (const snapshot of snapshots) {
        if (snapshot.kind !== 'file' || !v.is(fileChoiceSchema, snapshot.value)) {
          continue;
        }
        const fields = byCell.get(cellName) ?? new Map<number, PendingFileChoice>();
        const known = fields.get(snapshot.id);
        if (known?.key !== snapshot.value.key) {
          fields.set(snapshot.id, {
            key: snapshot.value.key,
            revision: snapshot.value.revision,
            held: undefined
          });
        }
        byCell.set(cellName, fields);
      }
    },
    move: (cellName: string, controlId: number, value: FileChoice): void => {
      const owner = byCell.get(cellName)?.get(controlId);
      if (owner === undefined || !checkIsNewFileChoice(owner, value)) {
        return;
      }
      const parsed = parseFileMove(value);
      const descriptor = readControls(cellName)?.find(control => control.id === controlId);
      if (descriptor?.kind === 'file' && !checkIsControlValue(descriptor, parsed)) {
        throw new TypeError('These files do not match the field’s accepted types or count.');
      }
      owner.revision = value.revision;
      if (!checkIsReady() || descriptor === undefined) {
        owner.held = parsed;
        return;
      }
      send({channel: RUNTIME_CHANNEL, type: 'set-control', cellName, controlId, value: parsed});
    },
    record: (cellName: string, controls: readonly ControlDescriptor[]): void => {
      const previous = byCell.get(cellName);
      const current = new Map<number, PendingFileChoice>();
      for (const control of controls) {
        if (control.kind !== 'file') {
          continue;
        }
        const owner = findFileChoiceOwner(previous, control) ?? {
          key: control.key,
          revision: control.revision,
          held: undefined
        };
        owner.revision = Math.max(owner.revision, control.revision);
        current.set(control.id, owner);
        replayFileChoice(cellName, control, owner, checkIsReady, send);
      }
      if (current.size === 0) {
        byCell.delete(cellName);
      } else {
        byCell.set(cellName, current);
      }
    }
  };
}

function checkIsNewFileChoice(owner: Pick<FileChoice, 'key' | 'revision'>, value: FileChoice): boolean {
  return owner.key === value.key && value.revision > owner.revision;
}

function parseFileMove(value: FileChoice): FileChoice {
  const parsed = v.safeParse(fileChoiceSchema, value);
  if (!parsed.success) {
    throw new RangeError(parsed.issues[0].message);
  }
  return parsed.output;
}

/** Numeric slots can move while the chooser's immutable identity stays the same. */
function findFileChoiceOwner(
  fields: ReadonlyMap<number, PendingFileChoice> | undefined,
  control: Extract<ControlDescriptor, {readonly kind: 'file'}>
): PendingFileChoice | undefined {
  const known = fields?.get(control.id);
  if (known?.key === control.key) {
    return known;
  }
  if (fields === undefined) {
    return undefined;
  }
  for (const candidate of fields.values()) {
    if (candidate.key === control.key) {
      return candidate;
    }
  }
  return undefined;
}

/** @sideEffect Clears a held move and sends it only after the live field can accept it. */
function replayFileChoice(
  cellName: string,
  control: Extract<ControlDescriptor, {readonly kind: 'file'}>,
  owner: PendingFileChoice,
  checkIsReady: () => boolean,
  send: (message: HostMessage) => void
): void {
  const value = owner.held;
  if (value === undefined || !checkIsReady()) {
    return;
  }
  owner.held = undefined;
  if (checkIsNewFileChoice(control, value) && checkIsControlValue(control, value)) {
    send({channel: RUNTIME_CHANNEL, type: 'set-control', cellName, controlId: control.id, value});
  }
}

function createChartQueries(
  state: {
    readonly isReady: boolean;
    readonly isDisposed: boolean;
    readonly manifest: RunManifest | undefined;
  },
  generationByCell: ReadonlyMap<string, number>,
  send: (message: HostMessage) => void
) {
  const figures = new Map<string, ChartOwner>();
  const waiting = new Map<number, PendingChartRedraw>();
  const next = {requestId: 0};
  const cancel = (requestId: number): void => {
    waiting.get(requestId)?.resolve(undefined);
    waiting.delete(requestId);
  };
  const cancelCell = (cellName: string): void => {
    for (const [requestId, query] of waiting) {
      if (query.cellName === cellName) {
        cancel(requestId);
      }
    }
  };
  const reset = (): void => {
    for (const requestId of waiting.keys()) {
      cancel(requestId);
    }
    figures.clear();
  };
  return {
    cancelCell,
    reset,
    read: (message: RuntimeMessage): void => {
      if (!('runId' in message) || !('name' in message) || message.runId !== state.manifest?.runId) {
        return;
      }
      cancelCell(message.name);
      figures.delete(message.name);
      if (message.type !== 'cell-finished' || message.display?.kind !== 'svg') {
        return;
      }
      recordFigure(figures, generationByCell, message.name, message.display);
    },
    answer: (message: v.InferOutput<typeof chartRedrawnMessageSchema>): void => {
      const query = waiting.get(message.requestId);
      if (query === undefined || query.cellName !== message.name || query.owner.chartId !== message.chartId) {
        return;
      }
      waiting.delete(message.requestId);
      if (figures.get(message.name) !== query.owner) {
        query.resolve(undefined);
      } else if (message.error !== undefined) {
        query.reject(new Error(message.error));
      } else {
        if (message.redraw === undefined) {
          figures.delete(message.name);
        }
        query.resolve(message.redraw);
      }
    },
    dropCells: (names: ReadonlySet<string>): void => {
      for (const name of names) {
        cancelCell(name);
        figures.delete(name);
      }
    },
    rename: (from: string, to: string): void => {
      cancelCell(from);
      moveRecord(figures, from, to);
    },
    dispose: (): void => {
      if (state.isReady && figures.size > 0) {
        const names = [...figures.keys()];
        for (let offset = 0; offset < names.length; offset += MAX_DROP_CELLS) {
          send({
            channel: RUNTIME_CHANNEL,
            type: 'drop-cells',
            names: names.slice(offset, offset + MAX_DROP_CELLS)
          });
        }
      }
      reset();
    },
    redrawChart: (
      cellName: string,
      chartId: number,
      limits: ChartLimits | undefined
    ): Promise<ChartRedraw | undefined> => {
      const owner = figures.get(cellName);
      if (state.isDisposed || !state.isReady || owner === undefined || owner.chartId !== chartId) {
        return Promise.resolve(undefined);
      }
      if (waiting.size >= MAX_PENDING_QUERIES) {
        throw new Error('Too many chart redraws are pending. Wait for one to finish.');
      }
      const requestId = next.requestId;
      const request = parseChartRequest({
        channel: RUNTIME_CHANNEL,
        type: 'redraw-chart',
        requestId,
        cellName,
        generation: owner.generation,
        chartId,
        limits
      });
      next.requestId += 1;
      const result = new Promise<ChartRedraw | undefined>((resolve, reject) => {
        waiting.set(requestId, {cellName, owner, resolve, reject});
      });
      send(request);
      return result;
    }
  };
}

/** @sideEffect Writes `figures`. */
function recordFigure(
  figures: Map<string, ChartOwner>,
  generationByCell: ReadonlyMap<string, number>,
  cellName: string,
  display: Extract<DisplayValue, {readonly kind: 'svg'}>
): void {
  const generation = generationByCell.get(cellName);
  if (display.chartId !== undefined && generation !== undefined) {
    figures.set(cellName, {chartId: display.chartId, generation});
  }
}

/** @throws When a chart request cannot cross the runtime boundary. */
function parseChartRequest(request: ChartRequest): ChartRequest {
  const parsed = v.safeParse(hostMessageSchema, request);
  if (!parsed.success) {
    throw new TypeError(`These chart limits cannot be used: ${parsed.issues[0].message}`);
  }
  if (parsed.output.type !== 'redraw-chart') {
    throw new TypeError('These chart limits cannot be used: Invalid request.');
  }
  return parsed.output;
}

/**
 * The one check of a kind waiting for its answer, since only the newest check's answer is still
 * wanted. A newer check lets the older go `unchecked`.
 */
export function createLatestCheck<Answer>(unchecked: Answer): {
  readonly ask: () => {readonly requestId: number; readonly answer: Promise<Answer>};
  readonly answer: (requestId: number, answer: Answer) => void;
  readonly letGo: () => void;
} {
  const state: {
    nextRequestId: number;
    waiting: {readonly requestId: number; readonly resolve: (answer: Answer) => void} | undefined;
  } = {nextRequestId: 0, waiting: undefined};
  const settle = (answer: Answer): void => {
    state.waiting?.resolve(answer);
    state.waiting = undefined;
  };
  return {
    ask: () => {
      settle(unchecked);
      const requestId = state.nextRequestId;
      state.nextRequestId += 1;
      const answer = new Promise<Answer>(resolve => {
        state.waiting = {requestId, resolve};
      });
      return {requestId, answer};
    },
    answer: (requestId, answer) => {
      if (state.waiting?.requestId === requestId) {
        settle(answer);
      }
    },
    letGo: () => settle(unchecked)
  };
}

/**
 * The table questions waiting for their answer, such as a page. Cell code can answer as the runtime, so
 * an answer counts only for a question still waiting, and once.
 */
export function createTableQueries<Answer>(): {
  readonly ask: (cellName: string) => {
    readonly requestId: number;
    readonly answer: Promise<Answer | undefined>;
  };
  readonly answer: (requestId: number, answer: Answer | undefined) => void;
  readonly dropCells: (names: ReadonlySet<string>) => void;
  readonly letGoAll: () => void;
} {
  const waiting = new Map<
    number,
    {
      readonly cellName: string;
      readonly resolve: (answer: Answer | undefined) => void;
    }
  >();
  const next = {requestId: 0};
  const answer = (requestId: number, given: Answer | undefined): void => {
    waiting.get(requestId)?.resolve(given);
    waiting.delete(requestId);
  };
  return {
    ask: cellName => {
      const requestId = next.requestId;
      next.requestId += 1;
      const asked = new Promise<Answer | undefined>(resolve => {
        waiting.set(requestId, {cellName, resolve});
      });
      // Questions go in by id, so the map's first key is the oldest.
      for (const oldest of [...waiting.keys()].slice(0, Math.max(0, waiting.size - MAX_PENDING_QUERIES))) {
        answer(oldest, undefined);
      }
      return {requestId, answer: asked};
    },
    answer,
    dropCells: names => {
      for (const [requestId, query] of waiting) {
        if (names.has(query.cellName)) {
          answer(requestId, undefined);
        }
      }
    },
    letGoAll: () => {
      for (const requestId of waiting.keys()) {
        answer(requestId, undefined);
      }
    }
  };
}

/**
 * Runs remain tracked while their admitted bodies can finish or their cells still own kept state.
 * Completing a later independent run cannot retire an earlier reader's permissions.
 * @sideEffect Tracks execution ownership and controls.
 */
export function createRunTracker(): {
  readonly track: (runId: number, cellNames: readonly string[], graph?: CapturedGraph) => void;
  readonly startCell: (runId: number, cellName: string) => void;
  readonly skipCell: (runId: number, cellName: string) => void;
  readonly finish: (
    runId: number,
    completion: NonNullable<v.InferOutput<typeof runtimeEnvelopeSchema>['completion']>
  ) => void;
  readonly checkCompletion: (
    completion: NonNullable<v.InferOutput<typeof runtimeEnvelopeSchema>['completion']>
  ) => boolean;
  readonly readRetainedRunIds: () => ReadonlySet<number>;
  readonly retainRunCells: (runId: number, names: ReadonlySet<string>) => void;
  readonly dropCells: (names: ReadonlySet<string>) => void;
  readonly renameCell: (from: string, to: string) => void;
  readonly checkIsTracked: (cellName: string) => boolean;
  /** Whether the run is tracked and holds the cell, or with no cell, whether it's tracked. */
  readonly checkIsInRun: (runId: number, cellName: string | undefined) => boolean;
  readonly setControls: (cellName: string, controls: readonly ControlDescriptor[]) => void;
  readonly readControls: (cellName: string) => readonly ControlDescriptor[] | undefined;
} {
  const cellsByRun = new Map<number, TrackedRun>();
  const runCountByCell = new Map<string, number>();
  const controlsByCell = new Map<string, readonly ControlDescriptor[]>();
  const ownerByCell = new Map<string, number>();
  const latest: {runId: number | undefined} = {runId: undefined};
  /** Host IDs are contiguous, so retired scopes stay recognizably issued without keeping their cells. */
  const issued = {lastRunId: -1};
  const queuedByRun = new Map<number, ReadonlySet<string>>();
  const releaseCell = (runId: number, cellName: string): void => {
    if (ownerByCell.get(cellName) === runId) {
      ownerByCell.delete(cellName);
    }
    const count = (runCountByCell.get(cellName) ?? 1) - 1;
    if (count > 0) {
      runCountByCell.set(cellName, count);
      return;
    }
    runCountByCell.delete(cellName);
    controlsByCell.delete(cellName);
  };
  const retainCells = (runId: number, run: TrackedRun, names: ReadonlySet<string>): void => {
    for (const name of run.cells) {
      if (!names.has(name)) {
        run.cells.delete(name);
        releaseCell(runId, name);
      }
    }
  };
  const prune = (): void => {
    const current = latest.runId === undefined ? undefined : cellsByRun.get(latest.runId);
    for (const [runId, run] of cellsByRun) {
      if (runId === latest.runId || !run.isFinished) {
        continue;
      }
      retainCells(runId, run, computeTrackedCells(runId, run, current, ownerByCell, queuedByRun.get(runId)));
      if (run.cells.size === 0) {
        cellsByRun.delete(runId);
      }
    }
  };
  return {
    track: (runId, cellNames, graph) => {
      const cells = new Set(cellNames);
      cellsByRun.set(runId, {
        cells,
        admittedCells: new Set(cellNames),
        roots: new Set(graph?.rootNames ?? cellNames),
        graph,
        isFinished: false
      });
      issued.lastRunId = runId;
      for (const cellName of cells) {
        runCountByCell.set(cellName, (runCountByCell.get(cellName) ?? 0) + 1);
      }
    },
    startCell: (runId, cellName) => {
      if (cellsByRun.get(runId)?.cells.has(cellName) !== true) {
        return;
      }
      ownerByCell.set(cellName, runId);
    },
    skipCell: (runId, cellName) => {
      const owner = ownerByCell.get(cellName);
      if (owner !== undefined && owner <= runId) {
        ownerByCell.delete(cellName);
      }
    },
    finish: (runId, completion) => {
      const run = cellsByRun.get(runId);
      if (run !== undefined) {
        run.isFinished = true;
        latest.runId = completion.currentRunId;
        queuedByRun.clear();
        for (const queued of completion.queued) {
          const tracked = cellsByRun.get(queued.runId);
          if (tracked !== undefined) {
            queuedByRun.set(queued.runId, new Set(queued.names.filter(name => tracked.cells.has(name))));
          }
        }
        prune();
      }
    },
    checkCompletion: completion =>
      (completion.currentRunId === undefined || cellsByRun.has(completion.currentRunId)) &&
      completion.queued.every(queued => {
        const run = cellsByRun.get(queued.runId);
        return run === undefined
          ? queued.runId <= issued.lastRunId
          : queued.names.every(name => run.admittedCells.has(name));
      }),
    readRetainedRunIds: () => new Set(cellsByRun.keys()),
    retainRunCells: (runId, names) => {
      const run = cellsByRun.get(runId);
      if (run === undefined) {
        return;
      }
      for (const root of run.roots) {
        if (!names.has(root)) {
          run.roots.delete(root);
        }
      }
      retainCells(runId, run, names);
      prune();
    },
    dropCells: names => {
      for (const [runId, run] of cellsByRun) {
        for (const name of names) {
          run.roots.delete(name);
          if (run.cells.delete(name)) {
            releaseCell(runId, name);
          }
        }
      }
      prune();
    },
    renameCell: (from, to) => {
      for (const run of cellsByRun.values()) {
        for (const names of [run.cells, run.admittedCells, run.roots]) {
          moveMember(names, from, to);
        }
      }
      for (const [runId, queued] of queuedByRun) {
        queuedByRun.set(runId, new Set([...queued].map(name => (name === from ? to : name))));
      }
      moveRecord(runCountByCell, from, to);
      moveRecord(controlsByCell, from, to);
      moveRecord(ownerByCell, from, to);
    },
    checkIsTracked: cellName => runCountByCell.has(cellName),
    checkIsInRun: (runId, cellName) => {
      const run = cellsByRun.get(runId);
      return run !== undefined && (cellName === undefined || run.cells.has(cellName));
    },
    setControls: (cellName, controls) => {
      if (runCountByCell.has(cellName)) {
        controlsByCell.set(cellName, controls);
      }
    },
    readControls: cellName => controlsByCell.get(cellName)
  };
}

/** Private namespaces survive while a current or kept root still reaches their actual owner. */
function computeTrackedCells(
  runId: number,
  run: TrackedRun,
  current: TrackedRun | undefined,
  ownerByCell: ReadonlyMap<string, number>,
  queued: ReadonlySet<string> | undefined
): ReadonlySet<string> {
  const roots = computeTrackedRoots(runId, run, current?.roots, ownerByCell, queued);
  if (run.graph === undefined) {
    return roots;
  }
  const names = new Set(roots);
  retainPrivateOwners(names, runId, run, current, ownerByCell, queued);
  expandTrackedInputs(names, run.graph.inputsByCell);
  removeUntrackedRoots(names, roots, run.graph.rootNames);
  return names;
}

/** @sideEffect Adds still-owned private namespaces to `names`. */
function retainPrivateOwners(
  names: Set<string>,
  runId: number,
  run: TrackedRun,
  current: TrackedRun | undefined,
  ownerByCell: ReadonlyMap<string, number>,
  queued: ReadonlySet<string> | undefined
): void {
  for (const name of run.cells) {
    if (!run.graph?.rootNames.has(name) && current?.cells.has(name) === true) {
      retainOwnedName(names, name, runId, ownerByCell, queued);
    }
  }
}

/** @sideEffect Adds a live or queued owner to `names`. */
function retainOwnedName(
  names: Set<string>,
  name: string,
  runId: number,
  ownerByCell: ReadonlyMap<string, number>,
  queued: ReadonlySet<string> | undefined
): void {
  if (ownerByCell.get(name) === runId || queued?.has(name) === true) {
    names.add(name);
  }
}

/** @sideEffect Expands `names` through captured dependencies. */
function expandTrackedInputs(names: Set<string>, inputsByCell: ReadonlyMap<string, readonly string[]>): void {
  for (const name of names) {
    for (const input of inputsByCell.get(name) ?? []) {
      names.add(input);
    }
  }
}

/** @sideEffect Removes graph roots outside the retained root set. */
function removeUntrackedRoots(
  names: Set<string>,
  roots: ReadonlySet<string>,
  graphRoots: ReadonlySet<string>
): void {
  for (const name of graphRoots) {
    if (!roots.has(name)) {
      names.delete(name);
    }
  }
}

function computeTrackedRoots(
  runId: number,
  run: TrackedRun,
  currentRoots: ReadonlySet<string> | undefined,
  ownerByCell: ReadonlyMap<string, number>,
  queued: ReadonlySet<string> | undefined
): ReadonlySet<string> {
  const roots = new Set<string>();
  for (const name of run.roots) {
    if (
      (currentRoots?.has(name) === true || queued?.has(name) === true) &&
      (ownerByCell.get(name) === runId || queued?.has(name) === true)
    ) {
      roots.add(name);
    }
  }
  return roots;
}
