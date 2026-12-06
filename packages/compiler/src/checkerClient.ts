import type {Notebook} from '@typerionlabs/format';

import {CHECKING_LANGUAGES} from '#/checkingLanguages.ts';
import type {SqlCompletionCatalog} from '#/sqlCompletionCatalog.ts';
import type {
  CheckerReply,
  CheckerWorker,
  CheckOutcome,
  LanguageAnswers,
  LanguageFeature,
  CheckerRequest,
  LanguageQuestion
} from '#/types/checker.ts';
import type {DependencyResolution, DependencyResolver} from '#/types/compile.ts';
import type {
  CellCompletions,
  CellHover,
  CellOffset,
  CellSignatureHelp,
  DefinitionTarget,
  ReferencesAnswer,
  RenameOutcome,
  ResolvedCompletion,
  LanguageCompletionItem
} from '#/types/language.ts';
import type {PythonCheckRecovery} from '#/types/python.ts';

/*
 * Types.
 */

/**
 * Checks notebooks and answers TypeScript, Python and Markdown language questions off the page's main
 * thread.
 *
 * A newer question of the same feature cancels the one before, so fast typing never queues stale work.
 * Hover definition checks use a separate lane from navigation, so neither cancels the other's answer.
 *
 * An answer holds for the text it was asked about, which may have changed by the time it arrives. A
 * completion, a resolved completion, and each cell of a rename or of references carry that text, and the
 * caller applies their edits or spans only while the cell still reads exactly so.
 */
export type NotebookChecker = {
  /**
   * Never rejects. A stopped or crashed checker recovers
   * on the next check. Imports stay pinned unless updated.
   */
  readonly check: (
    notebook: Notebook,
    options?: {readonly imports?: 'pinned' | 'update'}
  ) => Promise<CheckOutcome>;
  readonly sqlCompletionCatalog: (
    at: {readonly notebook: Notebook; readonly cell: string},
    options?: QuestionOptions
  ) => Promise<LanguageOutcome<SqlCompletionCatalog>>;
  readonly hover: (
    at: CellOffset,
    options?: QuestionOptions
  ) => Promise<LanguageOutcome<CellHover | undefined>>;
  readonly complete: (
    at: CellOffset,
    options?: TriggeredOptions
  ) => Promise<LanguageOutcome<CellCompletions | undefined>>;
  readonly resolveCompletion: (
    at: Omit<CellOffset, 'offset'>,
    item: LanguageCompletionItem,
    options?: QuestionOptions
  ) => Promise<LanguageOutcome<ResolvedCompletion>>;
  readonly signatureHelp: (
    at: CellOffset,
    options?: TriggeredOptions
  ) => Promise<LanguageOutcome<CellSignatureHelp | undefined>>;
  readonly definition: (
    at: CellOffset,
    options?: QuestionOptions & {readonly purpose?: 'navigation' | 'hover'}
  ) => Promise<LanguageOutcome<readonly DefinitionTarget[]>>;
  /** Every place the cells use the name at `at`, its definitions included. */
  readonly references: (
    at: CellOffset,
    options?: QuestionOptions
  ) => Promise<LanguageOutcome<ReferencesAnswer>>;
  readonly rename: (
    at: CellOffset,
    newName: string,
    options?: QuestionOptions
  ) => Promise<LanguageOutcome<RenameOutcome>>;
  readonly dispose: () => void;
};

export type LanguageOutcome<T> =
  | {readonly kind: 'answered'; readonly value: T}
  | {readonly kind: 'cancelled'}
  | {readonly kind: 'crashed'; readonly message: string};

export type QuestionOptions = {
  /** A question already in the worker still runs there, and its answer is dropped. */
  readonly signal?: AbortSignal;
};

export type TriggeredOptions = QuestionOptions & {
  readonly triggerCharacter?: string;
};

type SettlingReply = Exclude<CheckerReply, {readonly kind: 'resolve' | 'progress'}>;

/** A reply, a lost worker, or a replacement that pending checks can retry on. */
type Settlement =
  | SettlingReply
  | {readonly kind: 'unanswered'; readonly message: string}
  | {readonly kind: 'restarted'};

type Settle = (outcome: LanguageOutcome<unknown>) => void;

type QuestionLane = LanguageFeature | 'hoverDefinition';

type Lane = {
  isInWorker: boolean;
  caller: Settle | undefined;
  waiting: {readonly question: LanguageQuestion; readonly settle: Settle} | undefined;
};

/*
 * Constants.
 */

const STOPPED_MESSAGE = 'The checker was stopped.';

const DIED_MESSAGE = 'The checker stopped unexpectedly.';

/**
 * How long the worker may go owing an answer, with no sign of progress, before it's taken as stuck and
 * replaced. Any message from the worker counts as progress, so a slow first check is never cut off.
 */
const NO_PROGRESS_MS = 60_000;

const STALLED_MESSAGE = `The checker made no progress for ${NO_PROGRESS_MS / 1000} seconds.`;

const CANCELLED = {kind: 'cancelled'} as const;

/**
 * A checker over the worker `startWorker` starts. The worker starts on the first check or question,
 * never sooner.
 * @sideEffect The returned checker starts and stops workers.
 */
export function createCheckerClient(
  startWorker: () => CheckerWorker,
  resolve: DependencyResolver
): NotebookChecker {
  // `let` because a worker that died or was stopped is replaced on the next check or question.
  let worker: CheckerWorker | undefined;
  const pending = new Map<number, (settlement: Settlement) => void>();
  // `let` because each check and question takes the next id.
  let nextId = 0;
  const lanes = new Map<QuestionLane, Lane>();
  // `let` because each sign of progress starts it again.
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  // A later check must start with normal settings, while questions retain this check's recovery.
  let hasRecoveredWorker = false;
  let checkVersion = 0;
  let recoveredCheck:
    | {readonly notebook: Notebook; readonly recovery: ReadonlyMap<string, PythonCheckRecovery[string]>}
    | undefined;

  const rearm = (): void => {
    clearTimeout(watchdog);
    watchdog = undefined;
    if (pending.size > 0) {
      watchdog = setTimeout(() => {
        stop(STALLED_MESSAGE);
      }, NO_PROGRESS_MS);
    }
  };

  const settleAll = (message: string, mode: 'stopped' | 'restarting'): void => {
    for (const lane of lanes.values()) {
      lane.waiting?.settle(mode === 'restarting' ? CANCELLED : {kind: 'crashed', message});
      lane.waiting = undefined;
    }
    const waiting = [...pending.values()];
    pending.clear();
    for (const settle of waiting) {
      settle(mode === 'restarting' ? {kind: 'restarted'} : {kind: 'unanswered', message});
    }
  };

  const stop = (message: string, mode: 'stopped' | 'restarting' = 'stopped'): void => {
    worker?.terminate();
    worker = undefined;
    settleAll(message, mode);
    rearm();
  };

  /** An answer the worker can't be sent, such as one holding a function, fails that node's import. */
  const answerResolve = async (
    current: CheckerWorker,
    id: number,
    specifier: string,
    pinnedHash: string | undefined
  ): Promise<void> => {
    const resolution = await resolveSafely(resolve, specifier, pinnedHash);
    if (current !== worker) {
      return;
    }
    try {
      current.postMessage({kind: 'resolved', id, resolution});
    } catch (error) {
      const reason = `the resolver's answer couldn't be sent to the checker: ${describeError(error)}`;
      current.postMessage({kind: 'resolved', id, resolution: {kind: 'failed', reason}});
    }
    rearm();
  };

  const readWorker = (): CheckerWorker => {
    if (worker !== undefined) {
      return worker;
    }
    const started = startWorker();
    started.addEventListener('message', ({data}: {readonly data: CheckerReply}) => {
      if (worker !== started) {
        return;
      }
      if (data.kind === 'resolve') {
        void answerResolve(started, data.id, data.specifier, data.pinnedHash);
      } else if (data.kind !== 'progress') {
        const settle = pending.get(data.id);
        pending.delete(data.id);
        if (data.kind === 'crashed') {
          stop(data.message, data.pythonCell === undefined ? 'stopped' : 'restarting');
        }
        settle?.(data);
      }
      rearm();
    });
    const onDeath = (): void => {
      if (worker === started) {
        stop(DIED_MESSAGE);
      }
    };
    started.addEventListener('error', onDeath);
    started.addEventListener('messageerror', onDeath);
    worker = started;
    return started;
  };

  const withPythonRecovery = (request: CheckerRequest): CheckerRequest => {
    const snapshot = recoveredCheck;
    if (snapshot === undefined || (request.kind !== 'ask' && request.kind !== 'sqlCatalog')) {
      return request;
    }
    const notebook = request.kind === 'ask' ? request.question.notebook : request.notebook;
    const recovery = readMatchingPythonRecovery(notebook, snapshot.notebook, snapshot.recovery);
    return recovery === undefined ? request : {...request, pythonRecovery: recovery};
  };

  const send = (id: number, request: Parameters<CheckerWorker['postMessage']>[0]): void => {
    try {
      readWorker().postMessage(withPythonRecovery(request));
    } catch (error) {
      const settle = pending.get(id);
      pending.delete(id);
      settle?.({kind: 'unanswered', message: describeError(error)});
    }
    rearm();
  };

  const readLane = (feature: QuestionLane): Lane => {
    const known = lanes.get(feature);
    if (known !== undefined) {
      return known;
    }
    const lane: Lane = {isInWorker: false, caller: undefined, waiting: undefined};
    lanes.set(feature, lane);
    return lane;
  };

  const sendNext = (laneName: QuestionLane): void => {
    const lane = readLane(laneName);
    if (lane.isInWorker || lane.waiting === undefined) {
      return;
    }
    const {question, settle} = lane.waiting;
    lane.waiting = undefined;
    lane.isInWorker = true;
    lane.caller = settle;
    const id = nextId;
    nextId += 1;
    pending.set(id, reply => {
      lane.isInWorker = false;
      const caller = lane.caller;
      lane.caller = undefined;
      caller?.(readLanguageOutcome(reply, question.feature));
      sendNext(laneName);
    });
    send(id, {kind: 'ask', id, question});
  };

  const ask = <Feature extends LanguageFeature>(
    question: Extract<LanguageQuestion, {readonly feature: Feature}>,
    signal: AbortSignal | undefined,
    laneName: QuestionLane = question.feature
  ): Promise<LanguageOutcome<LanguageAnswers[Feature]>> => {
    if (!checkIsAnswerable(question)) {
      return Promise.reject(
        new Error(
          `The notebook has no TypeScript, Python, SQL or Markdown cell named \`${question.cell}\` to ask about.`
        )
      );
    }
    if (signal?.aborted === true) {
      return Promise.resolve(CANCELLED);
    }
    const lane = readLane(laneName);
    lane.waiting?.settle(CANCELLED);
    lane.caller?.(CANCELLED);
    lane.caller = undefined;
    const outcome = new Promise<LanguageOutcome<unknown>>(resolveOutcome => {
      const onAbort = (): void => {
        if (lane.waiting?.settle === settle) {
          lane.waiting = undefined;
        }
        if (lane.caller === settle) {
          lane.caller = undefined;
        }
        settle(CANCELLED);
      };
      // Releases the abort listener, because the signal may outlive many questions.
      const settle: Settle = settled => {
        signal?.removeEventListener('abort', onAbort);
        resolveOutcome(settled);
      };
      lane.waiting = {question, settle};
      signal?.addEventListener('abort', onAbort, {once: true});
    });
    sendNext(laneName);
    // The worker answers each feature in its own shape, which `readLanguageOutcome` checks.
    return outcome as Promise<LanguageOutcome<LanguageAnswers[Feature]>>;
  };

  return {
    check: (notebook, options) => {
      checkVersion += 1;
      const version = checkVersion;
      recoveredCheck = undefined;
      if (hasRecoveredWorker) {
        stop(STOPPED_MESSAGE);
        hasRecoveredWorker = false;
      }
      let recovery: Map<string, PythonCheckRecovery[string]> | undefined;
      return new Promise<CheckOutcome>(settle => {
        const dispatch = (): void => {
          const id = nextId;
          nextId += 1;
          pending.set(id, reply => {
            if (reply.kind === 'restarted') {
              dispatch();
              return;
            }
            const cell = readPythonFailureCell(reply, notebook);
            if (cell !== undefined && recovery?.get(cell) !== 'unavailable') {
              recovery ??= new Map();
              recovery.set(cell, recovery.get(cell) === 'opaque' ? 'unavailable' : 'opaque');
              hasRecoveredWorker = true;
              if (version === checkVersion && recoveredCheck?.recovery !== recovery) {
                recoveredCheck = {notebook, recovery};
              }
              // `stop` retired the trapped instance before this settlement.
              dispatch();
              return;
            }
            settle(readCheckOutcome(reply));
          });
          const request: Extract<CheckerRequest, {kind: 'check'}> = {
            kind: 'check',
            id,
            notebook,
            importPolicy: options?.imports ?? 'pinned'
          };
          if (recovery !== undefined) {
            send(id, {...request, pythonRecovery: Object.fromEntries(recovery)});
            return;
          }
          send(id, request);
        };
        dispatch();
      });
    },
    sqlCompletionCatalog: (at, options = {}) => {
      if (options.signal?.aborted === true) {
        return Promise.resolve(CANCELLED);
      }
      const id = nextId;
      nextId += 1;
      return new Promise<LanguageOutcome<SqlCompletionCatalog>>(resolveOutcome => {
        const onAbort = (): void => {
          pending.delete(id);
          resolveOutcome(CANCELLED);
          rearm();
        };
        pending.set(id, reply => {
          options.signal?.removeEventListener('abort', onAbort);
          if (reply.kind === 'sqlCatalog') {
            resolveOutcome({kind: 'answered', value: reply.value});
          } else if (
            reply.kind === 'restarted' ||
            (reply.kind === 'crashed' && reply.pythonCell !== undefined)
          ) {
            resolveOutcome(CANCELLED);
          } else if (reply.kind === 'crashed' || reply.kind === 'unanswered') {
            resolveOutcome({kind: 'crashed', message: reply.message});
          } else {
            resolveOutcome({
              kind: 'crashed',
              message: 'The checker answered a SQL catalog request with something else.'
            });
          }
        });
        options.signal?.addEventListener('abort', onAbort, {once: true});
        send(id, {kind: 'sqlCatalog', id, notebook: at.notebook, cell: at.cell});
      });
    },
    hover: (at, options = {}) => ask({feature: 'hover', ...at}, options.signal),
    complete: (at, options = {}) =>
      ask({feature: 'complete', ...at, triggerCharacter: options.triggerCharacter}, options.signal),
    resolveCompletion: (at, item, options = {}) =>
      ask({feature: 'resolveCompletion', notebook: at.notebook, cell: at.cell, item}, options.signal),
    signatureHelp: (at, options = {}) =>
      ask({feature: 'signatureHelp', ...at, triggerCharacter: options.triggerCharacter}, options.signal),
    definition: (at, options = {}) =>
      ask(
        {feature: 'definition', ...at},
        options.signal,
        options.purpose === 'hover' ? 'hoverDefinition' : 'definition'
      ),
    references: (at, options = {}) => ask({feature: 'references', ...at}, options.signal),
    rename: (at, newName, options = {}) => ask({feature: 'rename', ...at, newName}, options.signal),
    dispose: () => {
      stop(STOPPED_MESSAGE);
    }
  };
}

/*
 * Helpers.
 */

function readMatchingPythonRecovery(
  notebook: Notebook,
  snapshot: Notebook,
  recovery: ReadonlyMap<string, PythonCheckRecovery[string]>
): PythonCheckRecovery | undefined {
  const entries: [string, PythonCheckRecovery[string]][] = [];
  for (const [name, mode] of recovery) {
    const cell = notebook.cells.find(candidate => candidate.name === name);
    const source = snapshot.cells.find(candidate => candidate.name === name)?.source;
    if (
      cell !== undefined &&
      CHECKING_LANGUAGES[cell.language].checker === 'python' &&
      cell.source === source
    ) {
      entries.push([name, mode]);
    }
  }
  return entries.length === 0 ? undefined : Object.fromEntries(entries);
}

function readPythonFailureCell(reply: Settlement, notebook: Notebook): string | undefined {
  if (reply.kind !== 'crashed' || reply.pythonCell === undefined) {
    return undefined;
  }
  const cell = notebook.cells.find(candidate => candidate.name === reply.pythonCell);
  return cell !== undefined && CHECKING_LANGUAGES[cell.language].checker === 'python' ? cell.name : undefined;
}

function readCheckOutcome(reply: Exclude<Settlement, {kind: 'restarted'}>): CheckOutcome {
  switch (reply.kind) {
    case 'checked':
      return {kind: 'checked', result: reply.result, checkMs: reply.checkMs};
    case 'crashed':
      return {kind: 'crashed', message: reply.message};
    case 'unanswered':
      return {kind: 'unanswered', message: reply.message};
    case 'answered':
    case 'sqlCatalog':
      return {kind: 'crashed', message: 'The checker answered a check with a language answer.'};
  }
}

/** A lost worker fails language requests. Recovery cancels them so the caller can ask again. */
function readLanguageOutcome(reply: Settlement, feature: LanguageFeature): LanguageOutcome<unknown> {
  if (reply.kind === 'restarted' || (reply.kind === 'crashed' && reply.pythonCell !== undefined)) {
    return CANCELLED;
  }
  if (reply.kind === 'crashed' || reply.kind === 'unanswered') {
    return {kind: 'crashed', message: reply.message};
  }
  if (reply.kind === 'answered' && reply.answer.feature === feature) {
    return {kind: 'answered', value: reply.answer.value};
  }
  return {kind: 'crashed', message: `The checker answered a ${feature} question with something else.`};
}

const ANSWERABLE_BACKENDS = {
  typescript: true,
  python: true,
  lua: true,
  r: true,
  sql: true
} as const;

/** Whether a checker answers `question`. */
function checkIsAnswerable(question: LanguageQuestion): boolean {
  const cell = question.notebook.cells.find(candidate => candidate.name === question.cell);
  const backend =
    cell === undefined ? undefined : CHECKING_LANGUAGES[cell.language].features[question.feature];
  if (backend === undefined || backend === 'r-editor' || backend === 'sqlCatalog') {
    return false;
  }
  const answerable: Readonly<Record<typeof backend, boolean>> = ANSWERABLE_BACKENDS;
  const result = answerable[backend];
  if (result === undefined) {
    throw new Error(`Unknown question backend: ${String(backend)}`);
  }
  return result;
}

/** A resolver that threw fails its node's import, in the resolver's own words, rather than the check. */
async function resolveSafely(
  resolve: DependencyResolver,
  specifier: string,
  pinnedHash: string | undefined
): Promise<DependencyResolution> {
  try {
    return await resolve(specifier, pinnedHash);
  } catch (error) {
    return {kind: 'failed', reason: describeError(error)};
  }
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
