/*
 * The runtime's side of a language that runs in a Worker of its own, such as Python or R: one Worker,
 * made when the language's first cell runs, so a notebook without it never loads the language. Cells run
 * one at a time, in the order the runtime sends them.
 */

import type {SharedName} from '@typerionlabs/format';
import type {WorkerLanguage} from '@typerionlabs/format/languages';
import type {LuaPackageEnvironment} from '@typerionlabs/lua';
import type {PythonPackageEnvironment} from '@typerionlabs/python';
import * as v from 'valibot';

import {readControlSignal} from '#/sandbox/controls.ts';
import type {NamedDataFile, NamedDataFiles} from '#/sandbox/dataFiles.ts';
import {computeVegaAxes, readKnownVegaAxes} from '#/sandbox/display/vegaAxes.ts';
import {readNativeChart} from '#/sandbox/nativeChart.ts';
import type {NativeChart} from '#/sandbox/nativeChart.ts';
import {collectPickReferences, restorePickReply} from '#/sandbox/pickTransport.ts';
import type {PickReference} from '#/sandbox/pickTransport.ts';
import {captureReaderValue} from '#/sandbox/readerFiles.ts';
import type {NativeFileStart, ReaderFileOccurrence, ReaderFileReference} from '#/sandbox/readerFiles.ts';
import {checkIsSignal} from '#/sandbox/signals.ts';
import {prepareTableClone, restoreTableColumns} from '#/sandbox/tableColumns.ts';
import type {TableRow} from '#/sandbox/tables.ts';
import type {TablePicks} from '#/sandbox/tableSelection.ts';
import {nativeFileControlsSchema, nativeValueControlsSchema} from '#/schemas/controls.ts';
import type {ControlSnapshot, NativeFileControl, NativeValueControl} from '#/schemas/controls.ts';
import {chartIdSchema, chartLimitsSchema, chartRedrawSchema, figureValueSchema} from '#/schemas/displays.ts';
import type {ChartLimits, ChartRedraw, FigureValue} from '#/schemas/displays.ts';
import {FIGURE_CAPS, MAX_TEXT_LENGTH} from '#/schemas/limits.ts';
import {
  LOG_LEVELS,
  MAX_ERROR_LENGTH,
  MAX_LOG_ENTRIES,
  MAX_EXPORTS,
  MAX_LOG_ENTRY_LENGTH,
  laneInstalledPackagesSchema,
  runLoadingSchema,
  missingPackageSchema,
  rAnswerSchema,
  rSharesSchema,
  rQuestionSchema
} from '#/schemas/messages.ts';
import type {MissingPackage, PackageEcosystem, PackagePin, RAnswer, RQuestion} from '#/schemas/messages.ts';
import type {RunLoading} from '#/schemas/messages.ts';
import {tableDisplaySchema} from '#/schemas/tables.ts';

/*
 * Types.
 */

export type LaneLanguage = WorkerLanguage;

/** What a lane's cell receives of a cell it imports, by the module path the lane imports it as. */
export type LaneInput = {
  readonly language: 'typescript' | LaneLanguage;
  /** Each shared value that has a form in the lane's language, by name. */
  readonly values: Readonly<Record<string, unknown>>;
  /** Each shared name with no form there, such as a function, by what it is: `a function`. */
  readonly leftBehind: Readonly<Record<string, string>>;
  /** The module a same-language producer ran as, when its importer reads it at another path. */
  readonly modulePath?: string;
};

/**
 * The notebook's files a cell runs among. `folder` is its working directory, which holds the files
 * under their lock paths. To the Worker, `named` holds only the files it hasn't been sent.
 */
export type LaneNotebookFiles = NamedDataFiles & {readonly folder: string};

/** A request to the Worker: run one cell, given the cells it imports. */
export type LaneRunRequest<Language extends LaneLanguage = LaneLanguage> = {
  readonly id: number;
  readonly cellName: string;
  /** The cell incarnation, retained across ordinary reruns and replaced after permanent retirement. */
  readonly generation: number;
  /** The module the cell runs as, which its importers import: `cell.fetch_users`. */
  readonly modulePath: string;
  readonly source: string;
  readonly inputs: Readonly<Record<string, LaneInput>>;
  readonly pickReferences?: readonly PickReference[];
  /** The modules of the lane's cells whose last run finished, whose objects the Worker keeps. */
  readonly livePaths: readonly string[];
  readonly languageInput: {
    readonly python: {
      readonly language: 'python';
      readonly packages: PythonPackageEnvironment | undefined;
    };
    readonly r: {
      readonly language: 'r';
      /** Actual imported R namespaces and their captured notebook dependency closure. */
      readonly inputOrigins: readonly string[];
    };
    readonly lua: {
      readonly language: 'lua';
      readonly packages: LuaPackageEnvironment | undefined;
    };
  }[Language];
  /** Each package the notebook's lock pins, by name, which the cell's packages install at. */
  readonly pins: Readonly<Record<string, PackagePin>>;
  /** Where an R package's pinned archive may also be fetched, when CRAN lacks it. */
  readonly packageStore?: string;
  readonly fileControls?: readonly NativeFileStart[];
  /** Where the cell's value controls were left on its last run, which they start from. */
  readonly valueStarts?: readonly ControlSnapshot[];
  readonly fileReferences?: readonly ReaderFileReference[];
  readonly inputFileReferences?: readonly ReaderFileReference[];
  readonly fileOccurrences?: readonly ReaderFileOccurrence[];
  readonly tablePicks?: TablePicks;
  readonly notebookFiles: LaneNotebookFiles;
};

/** A private request to end a Worker after it closes the interpreter it owns. */
export type LaneDisposeRequest = {readonly type: 'dispose'};

/** A private request to prepare a native engine without running a cell. */
export type LanePreloadRequest = {readonly type: 'preload'};

/**
 * The port a Worker asks for its runtime's pinned files on, sent before any other request, and only when
 * the frame reads them from the shared runtime files origin.
 */
export type LaneRuntimeFilesRequest = {readonly type: 'runtime-files'; readonly port: MessagePort};

export type LaneResult = (
  | {
      readonly kind: 'finished';
      /** Each shared value in its JavaScript form, by name. */
      readonly exports: Readonly<Record<string, unknown>>;
      /** Each shared name that stays the lane's code, such as a function, by its type there. */
      readonly code: Readonly<Record<string, string>>;
      /**
       * Each export whose `exports` entry holds only its first items, by its whole length. Its whole
       * JavaScript form waits for `shareValues`.
       */
      readonly deferred?: Readonly<Record<string, number>>;
      rShares?: readonly SharedName[];
    }
  | {readonly kind: 'failed'; readonly error: string; readonly package?: MissingPackage}
) & {
  display?: FigureValue;
  table?: NativeTable;
  fileControls?: readonly NativeFileControl[];
  valueControls?: readonly NativeValueControl[];
  /** Captured in the host after wire validation, never a Worker reply field. */
  chart?: NativeChart;
};

export type Lane = {
  readonly run: (
    request: Omit<LaneRunRequest, 'id'>,
    onLoading?: (loading: RunLoading) => void
  ) => Promise<LaneResult>;
  /**
   * Ends the Worker when it is running `cellName`, as a cell that never ends needs, which fails that
   * run. False when it runs another cell or none.
   */
  readonly stop: (cellName: string) => boolean;
  /** Forgets a cell's retained namespace, ending the Worker only if that cell is running. */
  readonly dropCell: (cellName: string, modulePath: string) => void;
  /** Builds the whole JavaScript form of a finished cell's deferred exports, after queued runs. */
  readonly shareValues: (
    cellName: string,
    modulePath: string,
    names: readonly string[]
  ) => Promise<SharedValues>;
};

/** A cell's deferred exports in their JavaScript form, or why they could not be built. */
export type SharedValues =
  | {
      readonly kind: 'shared';
      readonly exports: Readonly<Record<string, unknown>>;
      readonly code: Readonly<Record<string, string>>;
    }
  | {readonly kind: 'failed'; readonly error: string};

export type PreloadLane = Lane & {readonly preload: () => void};

export type ChartLane = PreloadLane & {
  readonly redrawChart: (
    cellName: string,
    generation: number,
    chartId: number,
    limits: ChartLimits | undefined
  ) => Promise<ChartRedraw | undefined>;
  /**
   * Package adoption may retain only a Worker with no posted body or queued work.
   * @sideEffect Retires every used or queued Worker before its replacement environment runs.
   */
  readonly reset: () => void;
  readonly dispose: () => void;
};

export type RLane = Lane & {
  /**
   * What R says about `question` against the cell at `namespace`'s last run. `undefined` when R hasn't
   * started, while a run is in flight or queued, or when a newer question or a run replaces it, so a
   * question never starts R, never waits on a run and never holds one up.
   */
  readonly askR: (namespace: string, question: RQuestion) => Promise<RAnswer | undefined>;
};

/** The capabilities each worker configuration exposes. */
export type LaneFor<Config> = Config extends {readonly chartRedraw: 'supported'}
  ? ChartLane
  : Config extends {readonly rQuestions: 'supported'}
    ? RLane
    : Config extends {readonly preload: 'supported'}
      ? PreloadLane
      : Lane;

type PendingRedraw = {
  readonly cellName: string;
  readonly generation: number;
  readonly chartId: number;
  readonly worker: Worker;
  readonly resolve: (redraw: ChartRedraw | undefined) => void;
  readonly reject: (error: Error) => void;
  isSent: boolean;
};

type PendingRun = {
  readonly cellName: string;
  readonly modulePath: string;
  readonly generation: number;
  readonly resolve: (result: LaneResult) => void;
  readonly onLoading: ((loading: RunLoading) => void) | undefined;
};

export type LaneEvents = {
  /** A cell's printing, in batches, with how many older lines each left out. */
  readonly onLog: (
    cellName: string,
    generation: number,
    entries: readonly LaneLogEntry[],
    omitted: number
  ) => void;
  /**
   * The packages a cell's run installed, each with its archive's SHA-256, for the lock to pin, and the
   * bytes it downloaded to install them.
   */
  readonly onPackages: (
    cellName: string,
    generation: number,
    ecosystem: PackageEcosystem,
    packages: LanePackages,
    bytes: number
  ) => void;
  /**
   * The Worker ended, so every one of the lane's cells lost its objects with it. `endedBy` is the cell
   * running as it ended, which ended it.
   */
  readonly onEnd: (endedBy: string | undefined) => void;
};

/** A cell's exports from its last finished run, as the runtime keeps them for the cells that read it. */
export type SharedExports = {
  readonly language: LaneInput['language'];
  readonly values: Readonly<Record<string, unknown>>;
  /** Each shared name that stays the cell's own language's code, by its type there. */
  readonly code: Readonly<Record<string, string>>;
};

/** The language that reads a run's inputs. */
export type LaneReader = {
  /** The language as its messages name it. */
  readonly name: string;
  /** Refuses inputs the language would read back in another shape, before they are cloned. */
  readonly checkInputs: ((inputs: unknown) => void) | undefined;
};

/*
 * Constants.
 */

const RESTART_HINT = 'It starts afresh for the next run.';

const MAX_SCHEDULED_REDRAWS = 50;

const LANGUAGE_NAMES = {typescript: 'TypeScript', python: 'Python', r: 'R', lua: 'Lua'} as const;

/*
 * Schemas.
 */

const idSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(1));

const generationSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

const errorSchema = v.pipe(v.string(), v.maxLength(MAX_ERROR_LENGTH));

const logEntrySchema = v.strictObject({
  level: v.picklist(LOG_LEVELS),
  text: v.pipe(v.string(), v.maxLength(MAX_LOG_ENTRY_LENGTH))
});

const cellNameSchema = v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH));

export const laneChartRequestSchema = v.strictObject({
  type: v.literal('redraw-chart'),
  id: idSchema,
  cellName: cellNameSchema,
  generation: generationSchema,
  chartId: chartIdSchema,
  limits: v.undefinedable(chartLimitsSchema)
});

/** A request for a finished cell's deferred exports, which waits behind the Worker's queued runs. */
export const laneShareRequestSchema = v.strictObject({
  type: v.literal('share-values'),
  id: idSchema,
  cellName: cellNameSchema,
  modulePath: v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH)),
  names: v.pipe(v.array(v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH))), v.maxLength(MAX_EXPORTS))
});

/** A question about an R cell's last run, which the Worker answers outside its queue of runs. */
export const laneRQuestionSchema = v.strictObject({
  type: v.literal('ask-r'),
  id: idSchema,
  namespace: cellNameSchema,
  question: rQuestionSchema
});

const nativeTableSchema = v.strictObject({
  rows: v.custom<readonly TableRow[]>(
    input =>
      Array.isArray(input) &&
      input.every(row => typeof row === 'object' && row !== null && !Array.isArray(row))
  ),
  selection: tableDisplaySchema.entries.selection
});

/*
 * Inferred types.
 */

export type LaneLogEntry = v.InferOutput<typeof logEntrySchema>;

export type LanePackages = v.InferOutput<typeof laneInstalledPackagesSchema>;

export type LaneReply = v.InferOutput<ReturnType<typeof createReplySchema>>;

export type LaneChartRequest = v.InferOutput<typeof laneChartRequestSchema>;

export type LaneRQuestion = v.InferOutput<typeof laneRQuestionSchema>;

export type LaneShareRequest = v.InferOutput<typeof laneShareRequestSchema>;

export type NativeTable = v.InferOutput<typeof nativeTableSchema>;

/** @sideEffect The lane starts its Worker on its first run or engine preload. */
export function createWorkerLane<
  const Config extends {
    /** Starts the lane's Worker, which Vite finds and builds by its `new Worker(new URL(…))`. */
    readonly startWorker: () => Worker;
    /** Whether the parent ends the Worker or asks it to close its owned interpreter first. */
    readonly disposal: 'terminate' | 'close';
    /** The language as its messages name it: `Python`. */
    readonly languageName: string;
    /** A name the language can share. */
    readonly sharedNamePattern: RegExp;
    /**
     * Where the lane's Worker installs its cells' packages from, when it installs them itself. A lane
     * without one has no packages to report, so a report from its cells' code is dropped.
     */
    readonly packageEcosystem: PackageEcosystem | undefined;
    readonly chartRedraw?: 'supported';
    readonly rQuestions?: 'supported';
    readonly preload?: 'supported';
    /** A port to ask for runtime files on, for each Worker the lane starts, or undefined for none. */
    readonly openRuntimeFilesPort?: () => MessagePort | undefined;
  }
>(config: Config, events: LaneEvents): LaneFor<Config> {
  const replySchema = createReplySchema(config.sharedNamePattern);
  const stoppedMessage = `This cell was stopped before it finished. ${config.languageName} starts afresh for the next run.`;
  const retiredMessage = 'This cell was retired before its queued run started.';
  const disposedMessage = `${config.languageName} was disposed.`;
  const state: {
    worker: Worker | undefined;
    nextId: number;
    tail: Promise<unknown>;
    isDisposed: boolean;
    hasPostedBody: boolean;
    queuedRuns: number;
  } = {
    worker: undefined,
    nextId: 1,
    tail: Promise.resolve(),
    isDisposed: false,
    hasPostedBody: false,
    queuedRuns: 0
  };
  const generationByCell = new Map<string, number>();
  const queuedByCell = new Map<string, {count: number; isRetired: boolean}>();
  const redraws = config.chartRedraw === 'supported' ? new Map<number, PendingRedraw>() : undefined;
  const pending = new Map<number, PendingRun>();
  const shares = new Map<number, (shared: SharedValues) => void>();
  const answerShare = (id: number, shared: SharedValues): void => {
    shares.get(id)?.(shared);
    shares.delete(id);
  };
  const scaleReads = new Set<AbortController>();
  const questions =
    config.rQuestions === 'supported' ? new Map<number, (answer: RAnswer | undefined) => void>() : undefined;
  const answerQuestion = (id: number, answer: RAnswer | undefined): void => {
    questions?.get(id)?.(answer);
    questions?.delete(id);
  };
  /** @sideEffect Answers every waiting question with nothing, as a run or an ended Worker must. */
  const letGoQuestions = (): void => {
    for (const id of questions?.keys() ?? []) {
      answerQuestion(id, undefined);
    }
  };
  /**
   * The SHA-256 of each file each Worker holds, by folder and path. A Worker that ends takes its
   * files with it, so the next one is sent each file again.
   */
  const sentByWorker = new WeakMap<Worker, Map<string, Map<string, string>>>();
  /**
   * What each run's files change in its Worker's ledger, by run, kept until the Worker says it wrote
   * them. A run that fails first, as on a package that won't install, writes none.
   */
  const ledgerByRun = new Map<number, () => void>();

  /**
   * @sideEffect Ends the Worker and settles its work,
   * recovering live cells only while the runtime remains open.
   */
  const end = (stopped: Worker, error: string, ending: 'recover' | 'dispose' = 'recover'): void => {
    if (state.worker !== stopped) {
      return;
    }
    state.worker = undefined;
    state.hasPostedBody = false;
    for (const reading of scaleReads) {
      reading.abort(new Error('The native chart owner ended.'));
    }
    scaleReads.clear();
    if (config.disposal === 'terminate') {
      stopped.terminate();
    } else {
      stopped.postMessage(prepareTableClone({type: 'dispose'} satisfies LaneDisposeRequest));
    }
    const endedBy = pending.values().next().value?.cellName ?? findSentRedraw(redraws, undefined)?.cellName;
    settleLaneWork(pending, generationByCell, redraws, error);
    for (const resolve of shares.values()) {
      resolve({kind: 'failed', error});
    }
    shares.clear();
    letGoQuestions();
    ledgerByRun.clear();
    if (ending === 'recover') {
      events.onEnd(endedBy);
    }
  };

  const settle = (id: number, result: LaneResult): void => {
    const waiting = pending.get(id);
    if (waiting === undefined) {
      return;
    }
    waiting.resolve(normalizeNativeChart(result));
    pending.delete(id);
    ledgerByRun.delete(id);
  };

  /** @sideEffect Drops a refused Python body before its result unlocks the next queued run. */
  const retireRefusedRun = (id: number): void => {
    const owner = pending.get(id);
    const worker = state.worker;
    if (
      config.chartRedraw !== 'supported' ||
      owner === undefined ||
      worker === undefined ||
      generationByCell.get(owner.cellName) !== owner.generation
    ) {
      return;
    }
    generationByCell.delete(owner.cellName);
    worker.postMessage(
      prepareTableClone({
        type: 'drop-cell',
        cellName: owner.cellName,
        modulePath: owner.modulePath,
        generation: owner.generation
      })
    );
  };

  const answerRedraw = (id: number, redraw: ChartRedraw | undefined, error: string | undefined): void => {
    const query = redraws?.get(id);
    if (query === undefined) {
      return;
    }
    redraws?.delete(id);
    if (error !== undefined) {
      query.reject(new Error(error));
    } else if (redraw !== undefined && redraw.chartId !== query.chartId) {
      query.reject(new Error('Python answered for a different retained figure.'));
    } else {
      query.resolve(redraw);
    }
  };
  const cancelQueuedRedraws = (cellName: string): void => {
    if (redraws === undefined) {
      return;
    }
    for (const [id, query] of redraws) {
      if (query.cellName === cellName && !query.isSent) {
        answerRedraw(id, undefined, undefined);
      }
    }
  };

  const answer = (worker: Worker, reply: LaneReply): void => {
    const handlers: {
      readonly [Type in LaneReply['type']]: (reply: Extract<LaneReply, {readonly type: Type}>) => void;
    } = {
      loading: ({id, loading}) => pending.get(id)?.onLoading?.(loading),
      log: ({cellName, generation, entries, omitted}) => {
        if (generationByCell.get(cellName) === generation) {
          events.onLog(cellName, generation, entries, omitted);
        }
      },
      // Only the run the Worker is answering installed packages, whatever the reply says of itself.
      packages: ({id, installed, bytes}) => {
        const waiting = pending.get(id);
        if (config.packageEcosystem !== undefined && waiting !== undefined) {
          events.onPackages(
            waiting.cellName,
            waiting.generation,
            config.packageEcosystem,
            installed,
            bytes ?? 0
          );
        }
      },
      finished: ({id, exports, code, deferred, rShares, display, table, fileControls, valueControls}) => {
        const result: Extract<LaneResult, {readonly kind: 'finished'}> =
          deferred === undefined
            ? {kind: 'finished', exports, code}
            : {kind: 'finished', exports, code, deferred};
        if (rShares !== undefined) {
          result.rShares = rShares;
        }
        if (fileControls !== undefined) {
          result.fileControls = fileControls;
        }
        if (valueControls !== undefined) {
          result.valueControls = valueControls;
        }
        if (display !== undefined) {
          result.display = display;
        }
        if (table !== undefined) {
          result.table = table;
        }
        settle(id, result);
      },
      synced: ({id}) => {
        ledgerByRun.get(id)?.();
        ledgerByRun.delete(id);
      },
      'chart-redrawn': ({id, redraw, error}) => answerRedraw(id, redraw, error),
      'values-shared': ({id, exports, code, error}) =>
        answerShare(
          id,
          error === undefined
            ? {kind: 'shared', exports: exports ?? {}, code: code ?? {}}
            : {kind: 'failed', error}
        ),
      'r-answered': ({id, answer}) => answerQuestion(id, answer),
      'chart-axes': ({id, specJson, channels, port}) => {
        if (!pending.has(id)) {
          port.close();
          return;
        }
        const reading = new AbortController();
        scaleReads.add(reading);
        void (async () => {
          try {
            const axes =
              readKnownVegaAxes(specJson, channels) ??
              (await computeVegaAxes(specJson, channels, reading.signal));
            if (state.worker === worker && pending.has(id)) {
              port.postMessage({axes});
            }
          } catch (error) {
            if (state.worker === worker && pending.has(id)) {
              port.postMessage({
                error: (error instanceof Error ? error.message : String(error)).slice(0, MAX_ERROR_LENGTH)
              });
            }
          } finally {
            scaleReads.delete(reading);
            port.close();
          }
        })();
      },
      failed: ({
        id,
        error,
        isFatal,
        fileControls,
        valueControls,
        display,
        table,
        package: missingPackage
      }) => {
        if (isFatal) {
          end(worker, error);
          return;
        }
        settle(id, {
          kind: 'failed',
          error,
          fileControls,
          valueControls,
          display,
          table,
          package: missingPackage
        });
      },
      fatal: ({error}) => end(worker, error)
    };
    // TypeScript can't tie each handler to its reply type through the lookup.
    (handlers[reply.type] as (reply: LaneReply) => void)(reply);
  };

  /** A reply the runtime can't read still ends its run, so the cell never waits for good. */
  const refuse = (data: unknown, issue: string): void => {
    const id = readReplyId(data);
    if (id !== undefined && redraws?.has(id)) {
      answerRedraw(id, undefined, `${config.languageName} sent an unreadable figure: ${issue}`);
      return;
    }
    if (id !== undefined && shares.has(id)) {
      answerShare(id, {
        kind: 'failed',
        error: `${config.languageName} sent a result the runtime can't read: ${issue}`
      });
      return;
    }
    if (id !== undefined) {
      retireRefusedRun(id);
      settle(id, {
        kind: 'failed',
        error: `${config.languageName} sent a result the runtime can't read: ${issue}`
      });
    }
  };

  const recoverReply = (started: Worker, data: unknown, error: unknown): void => {
    const envelope = readReplyEnvelopeField(data, 'value');
    const value = readReplyEnvelopeField(envelope, 'reply') ?? envelope;
    const issue = error instanceof Error ? error.message : String(error);
    const id = readReplyId(value);
    if (id !== undefined && (pending.has(id) || redraws?.has(id) || shares.has(id))) {
      refuse(value, issue);
    } else {
      end(started, `${config.languageName} sent a result the runtime can't read: ${issue}`);
    }
  };

  const readWorker = (): Worker => {
    if (state.worker !== undefined) {
      return state.worker;
    }
    const started = config.startWorker();
    state.worker = started;
    const runtimeFilesPort = config.openRuntimeFilesPort?.();
    if (runtimeFilesPort !== undefined) {
      const request: LaneRuntimeFilesRequest = {type: 'runtime-files', port: runtimeFilesPort};
      started.postMessage(prepareTableClone(request), [runtimeFilesPort]);
    }
    // An error nothing in the Worker caught, or a Worker that never started, answers nothing, which
    // would leave its cell running for good.
    started.addEventListener('error', event => {
      event.preventDefault();
      end(started, describeCrash(config.languageName, event.message));
    });
    started.addEventListener('messageerror', () =>
      end(started, describeCrash(config.languageName, undefined))
    );
    started.addEventListener('message', (event: MessageEvent<unknown>) => {
      if (state.worker !== started) {
        return;
      }
      try {
        const value = restorePickReply(restoreTableColumns(event.data));
        const parsed = v.safeParse(replySchema, value);
        if (parsed.success) {
          answer(started, parsed.output);
        } else {
          refuse(value, parsed.issues[0].message);
        }
      } catch (error) {
        recoverReply(started, event.data, error);
      }
    });
    return started;
  };

  const runNow = (
    request: Omit<LaneRunRequest, 'id'>,
    onLoading: ((loading: RunLoading) => void) | undefined
  ): Promise<LaneResult> =>
    new Promise(resolve => {
      letGoQuestions();
      const id = state.nextId;
      state.nextId += 1;
      generationByCell.set(request.cellName, request.generation);
      pending.set(id, {
        cellName: request.cellName,
        modulePath: request.modulePath,
        generation: request.generation,
        onLoading,
        resolve
      });
      try {
        const pickReferences = collectPickReferences(request.inputs);
        const worker = readWorker();
        const files = request.notebookFiles;
        const sent = readSentFiles(sentByWorker, worker, files.folder);
        const unsent = listUnsentFiles(files, sent);
        const named = unsent.map(file => ({path: file.path, bytes: file.bytes.slice()}));
        const body: LaneRunRequest = {...request, id, notebookFiles: {...files, named}};
        const payload = pickReferences.length === 0 ? body : {...body, pickReferences};
        const transport = prepareTableClone(payload);
        worker.postMessage(transport, {transfer: named.map(file => file.bytes.buffer)});
        state.hasPostedBody = true;
        // Once synced, the Worker has removed each file the lock no longer pins as it was sent. A write
        // that fails ends the Worker, so the ledger holds what the Worker holds.
        ledgerByRun.set(id, () => {
          for (const [path, sha256] of sent) {
            if (files.listed[path] !== sha256) {
              sent.delete(path);
            }
          }
          for (const file of unsent) {
            sent.set(file.path, file.sha256);
          }
        });
      } catch (error) {
        settle(id, {
          kind: 'failed',
          error: (error instanceof Error ? error.message : String(error)).slice(0, MAX_ERROR_LENGTH)
        });
      }
    });

  const lane: Lane = {
    run: (request, onLoading) => {
      const cellName = request.cellName;
      cancelQueuedRedraws(cellName);
      const queuedCell = queuedByCell.get(cellName);
      const queued = queuedCell ?? {count: 0, isRetired: false};
      if (queuedCell === undefined) {
        queuedByCell.set(cellName, queued);
      }
      queued.count += 1;
      state.queuedRuns += 1;
      const result = state.tail.then<LaneResult>(() => {
        state.queuedRuns -= 1;
        queued.count -= 1;
        // A retired queue can drain after a new incarnation has queued under the same name.
        if (queued.count === 0 && queuedByCell.get(cellName) === queued) {
          queuedByCell.delete(cellName);
        }
        if (state.isDisposed) {
          return {kind: 'failed', error: disposedMessage};
        }
        if (queued.isRetired) {
          return {kind: 'failed', error: retiredMessage};
        }
        return runNow(request, onLoading);
      });
      state.tail = result;
      return result;
    },
    stop: cellName => {
      cancelQueuedRedraws(cellName);
      const isRunning =
        [...pending.values()].some(waiting => waiting.cellName === cellName) ||
        findSentRedraw(redraws, cellName) !== undefined;
      if (state.worker === undefined || !isRunning) {
        return false;
      }
      end(state.worker, stoppedMessage);
      return true;
    },
    shareValues: (cellName, modulePath, names) => {
      const id = state.nextId;
      state.nextId += 1;
      const answered = new Promise<SharedValues>(resolve => {
        shares.set(id, resolve);
      });
      state.tail = state.tail.then(async () => {
        const worker = state.worker;
        if (state.isDisposed || worker === undefined) {
          answerShare(id, {
            kind: 'failed',
            error: `${modulePath} ran in a ${config.languageName} that has since stopped, so it runs again before this cell.`
          });
          return;
        }
        const request: LaneShareRequest = {type: 'share-values', id, cellName, modulePath, names: [...names]};
        worker.postMessage(prepareTableClone(request));
        await answered;
      });
      return answered;
    },
    dropCell: (cellName, modulePath) => {
      const isRunning =
        [...pending.values()].some(waiting => waiting.cellName === cellName) ||
        findSentRedraw(redraws, cellName) !== undefined;
      const queued = queuedByCell.get(cellName);
      if (queued !== undefined) {
        queued.isRetired = true;
        queuedByCell.delete(cellName);
      }
      const generation = generationByCell.get(cellName);
      generationByCell.delete(cellName);
      if (state.worker === undefined) {
        return;
      }
      if (isRunning) {
        end(state.worker, stoppedMessage);
        return;
      }
      if (redraws !== undefined) {
        for (const [id, query] of redraws) {
          if (query.cellName === cellName) {
            answerRedraw(id, undefined, undefined);
          }
        }
      }
      if (generation !== undefined) {
        state.worker.postMessage(prepareTableClone({type: 'drop-cell', cellName, modulePath, generation}));
      }
    }
  };
  if (questions !== undefined) {
    const askR: RLane['askR'] = (namespace, question) => {
      const worker = state.worker;
      if (worker === undefined || pending.size > 0 || queuedByCell.size > 0) {
        return Promise.resolve(undefined);
      }
      letGoQuestions();
      const id = state.nextId;
      state.nextId += 1;
      const request: LaneRQuestion = {type: 'ask-r', id, namespace, question};
      return new Promise(resolve => {
        questions.set(id, resolve);
        worker.postMessage(prepareTableClone(request));
      });
    };
    return {...lane, askR} as LaneFor<Config>;
  }
  if (redraws === undefined && config.preload !== 'supported') {
    return lane as LaneFor<Config>;
  }
  const preload: PreloadLane['preload'] = () => {
    if (state.isDisposed || state.worker !== undefined) {
      return;
    }
    readWorker().postMessage(prepareTableClone({type: 'preload'} satisfies LanePreloadRequest));
  };
  if (redraws === undefined) {
    return {...lane, preload} as LaneFor<Config>;
  }
  // Cancelled queries retain their callback until the shared tail drains it.
  let scheduledRedrawCount = 0;
  const redrawChart: ChartLane['redrawChart'] = (cellName, generation, chartId, limits) => {
    const worker = state.worker;
    if (worker === undefined || generationByCell.get(cellName) !== generation) {
      return Promise.resolve(undefined);
    }
    if (scheduledRedrawCount >= MAX_SCHEDULED_REDRAWS) {
      return Promise.reject(
        new Error('Too many chart redraws are scheduled. Wait for pending work to finish.')
      );
    }
    scheduledRedrawCount += 1;
    const id = state.nextId;
    state.nextId += 1;
    const request: LaneChartRequest = {type: 'redraw-chart', id, cellName, generation, chartId, limits};
    const answered = new Promise<ChartRedraw | undefined>((resolve, reject) => {
      redraws.set(id, {cellName, generation, chartId, worker, resolve, reject, isSent: false});
    });
    state.tail = state.tail.then(async () => {
      try {
        const query = redraws.get(id);
        if (query === undefined) {
          return;
        }
        if (state.worker !== query.worker || generationByCell.get(cellName) !== generation) {
          answerRedraw(id, undefined, undefined);
          return;
        }
        query.isSent = true;
        worker.postMessage(prepareTableClone(request));
        await answered;
      } catch (error) {
        answerRedraw(id, undefined, error instanceof Error ? error.message : String(error));
      } finally {
        scheduledRedrawCount -= 1;
      }
    });
    return answered;
  };
  return {
    ...lane,
    redrawChart,
    preload,
    reset: () => {
      if (state.worker !== undefined && (state.hasPostedBody || state.queuedRuns > 0)) {
        end(state.worker, 'Python packages changed.', 'dispose');
      }
    },
    dispose: () => {
      state.isDisposed = true;
      if (state.worker !== undefined) {
        end(state.worker, disposedMessage, 'dispose');
      }
    }
  } as LaneFor<Config>;
}

/*
 * Helpers.
 */

/** The named files the Worker doesn't hold at the SHA-256 the lock pins now. */
function listUnsentFiles(
  files: LaneNotebookFiles,
  sent: ReadonlyMap<string, string>
): readonly (NamedDataFile & {readonly sha256: string})[] {
  return files.named
    .map(file => ({...file, sha256: files.listed[file.path]}))
    .filter(file => sent.get(file.path) !== file.sha256);
}

/** @sideEffect Starts `worker`'s ledger for `folder` on its first use. */
function readSentFiles(
  sentByWorker: WeakMap<Worker, Map<string, Map<string, string>>>,
  worker: Worker,
  folder: string
): Map<string, string> {
  const byFolder = sentByWorker.get(worker) ?? new Map<string, Map<string, string>>();
  sentByWorker.set(worker, byFolder);
  const sent = byFolder.get(folder) ?? new Map<string, string>();
  byFolder.set(folder, sent);
  return sent;
}

/**
 * Captures one run's imported exports together so native aliases survive across names and cells.
 * Native refusal is isolated per export only after the shared capture fails.
 * @sideEffect Reads signals and authored accessors.
 */
export function readLaneInputs(
  exported: Readonly<Record<string, SharedExports>>,
  reader: LaneReader
): Readonly<Record<string, LaneInput>> {
  const inputs: Record<string, ReturnType<typeof readLaneInput>> = Object.create(null);
  const entries = Object.entries(exported);
  if (entries.length === 0) {
    return inputs;
  }
  for (const [modulePath, shared] of entries) {
    inputs[modulePath] = readLaneInput(shared);
  }
  reader.checkInputs?.(inputs);
  const captured = captureReaderValue(inputs);
  if (captured !== undefined) {
    return captured.value;
  }
  refuseUncloneableExports(inputs, reader.name);
  const remaining = captureReaderValue(inputs);
  if (remaining === undefined) {
    throw new Error('The imported values changed while their uncloneable exports were being isolated.');
  }
  return remaining.value;
}

/** @sideEffect Reads signal values while the importing cell owns their subscriptions. */
function readLaneInput(exported: SharedExports) {
  const values: Record<string, unknown> = Object.create(null);
  const leftBehind: Record<string, string> = Object.create(null);
  for (const [name, shared] of Object.entries(exported.values)) {
    let value = shared;
    if (checkIsSignal(shared)) {
      value = readControlSignal(shared);
    }
    if (typeof value === 'function') {
      leftBehind[name] = 'a function, which only TypeScript cells can import';
      continue;
    }
    values[name] = value;
  }
  const ownerName = LANGUAGE_NAMES[exported.language];
  for (const [name, type] of Object.entries(exported.code)) {
    leftBehind[name] =
      `${computeArticle(ownerName)} ${ownerName} ${type}, which only ${ownerName} cells can import`;
  }
  return {language: exported.language, values, leftBehind};
}

/**
 * Accessors may run again here and in the final capture. Only that final snapshot reaches the lane.
 * @sideEffect Removes refused exports from the owned input records.
 */
function refuseUncloneableExports(
  inputs: Record<string, ReturnType<typeof readLaneInput>>,
  readerName: string
): void {
  for (const input of Object.values(inputs)) {
    for (const [name, value] of Object.entries(input.values)) {
      if (captureReaderValue(value) !== undefined) {
        continue;
      }
      delete input.values[name];
      input.leftBehind[name] = `a value with no ${readerName} form, which only TypeScript cells can import`;
    }
  }
}

/** @sideEffect Settles the ended Worker's runs and redraws, and clears their generations. */
function settleLaneWork(
  pending: Map<number, PendingRun>,
  generationByCell: Map<string, number>,
  redraws: Map<number, PendingRedraw> | undefined,
  error: string
): void {
  for (const waiting of pending.values()) {
    waiting.resolve({kind: 'failed', error});
  }
  pending.clear();
  generationByCell.clear();
  if (redraws === undefined) {
    return;
  }
  for (const query of redraws.values()) {
    query.resolve(undefined);
  }
  redraws.clear();
}

/**
 * A lane's cell code can post from the Worker as the runner does, so the runtime reads every reply
 * through this before it trusts one.
 */
function createReplySchema(sharedNamePattern: RegExp) {
  const sharedNameSchema = v.pipe(v.string(), v.regex(sharedNamePattern), v.maxLength(MAX_TEXT_LENGTH));
  return v.variant('type', [
    v.strictObject({type: v.literal('loading'), id: idSchema, loading: runLoadingSchema}),
    v.strictObject({
      type: v.literal('log'),
      cellName: cellNameSchema,
      generation: generationSchema,
      entries: v.pipe(v.array(logEntrySchema), v.maxLength(MAX_LOG_ENTRIES)),
      omitted: v.pipe(v.number(), v.safeInteger(), v.minValue(0))
    }),
    v.strictObject({
      type: v.literal('packages'),
      id: idSchema,
      installed: laneInstalledPackagesSchema,
      /** What the run downloaded to install them. */
      bytes: v.optional(v.pipe(v.number(), v.safeInteger(), v.minValue(0)))
    }),
    v.pipe(
      v.strictObject({
        type: v.literal('finished'),
        id: idSchema,
        exports: createSharedRecordSchema(sharedNameSchema, v.unknown()),
        code: createSharedRecordSchema(sharedNameSchema, v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH))),
        deferred: v.optional(
          createSharedRecordSchema(sharedNameSchema, v.pipe(v.number(), v.safeInteger(), v.minValue(0)))
        ),
        rShares: v.optional(rSharesSchema),
        display: v.optional(figureValueSchema),
        table: v.optional(nativeTableSchema),
        fileControls: v.optional(nativeFileControlsSchema),
        valueControls: v.optional(nativeValueControlsSchema)
      }),
      // A drawn chart's plotted values ride as a table with no selection, backing the figure.
      v.check(
        reply =>
          reply.display === undefined || reply.table === undefined || reply.table.selection === undefined,
        'A native cell reports one figure or table, and only a chart backs its figure with rows.'
      )
    ),
    v.strictObject({
      type: v.literal('chart-redrawn'),
      id: idSchema,
      redraw: v.optional(chartRedrawSchema),
      error: v.optional(errorSchema)
    }),
    v.strictObject({
      type: v.literal('values-shared'),
      id: idSchema,
      exports: v.optional(createSharedRecordSchema(sharedNameSchema, v.unknown())),
      code: v.optional(
        createSharedRecordSchema(sharedNameSchema, v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH)))
      ),
      error: v.optional(errorSchema)
    }),
    /** No `answer` while busy, before any run, or when R couldn't answer. */
    v.strictObject({type: v.literal('r-answered'), id: idSchema, answer: v.optional(rAnswerSchema)}),
    v.strictObject({
      type: v.literal('chart-axes'),
      id: idSchema,
      specJson: v.pipe(v.string(), v.maxLength(FIGURE_CAPS['vega-lite'].length)),
      channels: v.pipe(v.array(v.picklist(['x', 'y', 'color'])), v.minLength(1), v.maxLength(2)),
      port: v.instance(MessagePort)
    }),
    /** `isFatal` when the language can't go on, so the Worker must end. */
    v.strictObject({
      type: v.literal('failed'),
      id: idSchema,
      error: errorSchema,
      isFatal: v.boolean(),
      fileControls: v.optional(nativeFileControlsSchema),
      valueControls: v.optional(nativeValueControlsSchema),
      display: v.optional(figureValueSchema),
      table: v.optional(nativeTableSchema),
      package: v.optional(missingPackageSchema)
    }),
    /** The language failed past recovery from an error no code caught, as one a cell's task threw. */
    v.strictObject({type: v.literal('fatal'), error: errorSchema}),
    /** The run's notebook files are written, so they count as the Worker's from now on. */
    v.strictObject({type: v.literal('synced'), id: idSchema})
  ]);
}

/**
 * Keeps every own name and value identity. Value schemas validate without transforming their inputs.
 */
function createSharedRecordSchema<Value extends v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>>(
  nameSchema: v.BaseSchema<string, string, v.BaseIssue<unknown>>,
  valueSchema: Value
) {
  return v.custom<Record<string, v.InferOutput<Value>>>(input => {
    if (input === null || typeof input !== 'object') {
      return false;
    }
    const names = Object.keys(input);
    return names.length <= MAX_EXPORTS && checkSharedRecordEntries(input, names, nameSchema, valueSchema);
  }, 'Shared export names and values must fit their lane.');
}

function checkSharedRecordEntries(
  record: object,
  names: readonly string[],
  nameSchema: v.BaseSchema<string, string, v.BaseIssue<unknown>>,
  valueSchema: v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>
): boolean {
  for (const name of names) {
    if (!v.is(nameSchema, name)) {
      return false;
    }
    if (!v.is(valueSchema, Reflect.get(record, name))) {
      return false;
    }
  }
  return true;
}

function readReplyEnvelopeField(value: unknown, name: string): unknown {
  return value !== null && typeof value === 'object'
    ? Object.getOwnPropertyDescriptor(value, name)?.value
    : undefined;
}

function readReplyId(data: unknown): number | undefined {
  if (data === null || typeof data !== 'object') {
    return undefined;
  }
  const id = Object.getOwnPropertyDescriptor(data, 'id')?.value;
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

function describeCrash(languageName: string, reason: string | undefined): string {
  const because = reason === undefined || reason === '' ? '' : ` (${reason})`;
  return `${languageName} stopped unexpectedly${because}. ${RESTART_HINT}`.slice(0, MAX_ERROR_LENGTH);
}

/** `a` or `an`, as a language's name is spoken: an R function, a Python function. */
function computeArticle(languageName: string): string {
  return /^[AEFHILMNORSX]$|^[AEIOU]/.test(languageName) ? 'an' : 'a';
}

function findSentRedraw(
  queries: ReadonlyMap<number, PendingRedraw> | undefined,
  cellName: string | undefined
): PendingRedraw | undefined {
  if (queries === undefined) {
    return undefined;
  }
  for (const query of queries.values()) {
    if (query.isSent && (cellName === undefined || query.cellName === cellName)) {
      return query;
    }
  }
  return undefined;
}

/** @sideEffect Captures a native chart's complete backing in the host. */
function normalizeNativeChart(result: LaneResult): LaneResult {
  validateNativeDisplayAuthority(result.display);
  const chartCall = readNativeChartCall(result.valueControls ?? []);
  if (chartCall === undefined) {
    if (result.kind === 'failed' && (result.display !== undefined || result.table !== undefined)) {
      throw new TypeError('A failed native body retains figure source only for its actual chart pick call.');
    }
    return result;
  }
  const chart = readNativeChart(chartCall, result.display, result.table);
  return {...result, display: chart.display, table: chart.table, chart};
}

function readNativeChartCall(calls: readonly NativeValueControl[]): NativeChart['call'] | undefined {
  let chartCall: NativeChart['call'] | undefined;
  for (const call of calls) {
    if (call.kind !== 'chartPick' || !('source' in call)) {
      continue;
    }
    if (chartCall !== undefined) {
      throw new TypeError('A native body binds one chart. Put another chart in its own cell.');
    }
    chartCall = call;
  }
  return chartCall;
}

function validateNativeDisplayAuthority(display: FigureValue | undefined): void {
  if (display === undefined) {
    return;
  }
  if (display.pick !== undefined || display.data !== undefined) {
    throw new TypeError('Native figure picks and displayed backing are assigned by the runtime.');
  }
}
