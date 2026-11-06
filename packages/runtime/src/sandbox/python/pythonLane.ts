/*
 * The runtime's side of Python: one Worker, made when the first Python cell runs, so a notebook with no
 * Python never loads Pyodide. Cells run one at a time, in the order the runtime sends them.
 */

import * as v from 'valibot';

import {MAX_ERROR_LENGTH, MAX_LOG_ENTRIES, MAX_LOG_ENTRY_LENGTH} from '#/schemas/messages.ts';

/*
 * Types.
 */

/** What a Python cell receives of a cell it imports, by the module Python imports it as. */
export type PythonInput = {
  readonly language: 'python' | 'typescript';
  /** Each shared value that has a Python form, by name. */
  readonly values: Readonly<Record<string, unknown>>;
  /** Each shared name with no Python form, such as a function, by what it is: `a function`. */
  readonly leftBehind: Readonly<Record<string, string>>;
};

/** A request to the Worker: run one cell, given the cells it imports. */
export type PythonRunRequest = {
  readonly id: number;
  readonly cellName: string;
  /** The module the cell runs as, which its importers import: `cell.fetch_users`. */
  readonly modulePath: string;
  readonly source: string;
  readonly inputs: Readonly<Record<string, PythonInput>>;
  /** The modules of the Python cells whose last run finished, whose objects the Worker keeps. */
  readonly livePaths: readonly string[];
};

export type PythonResult =
  | {
      readonly kind: 'finished';
      /** Each shared value in its JavaScript form, by name. */
      readonly exports: Readonly<Record<string, unknown>>;
      /** Each shared name that stays Python code, such as a function, by its Python type. */
      readonly code: Readonly<Record<string, string>>;
    }
  | {readonly kind: 'failed'; readonly error: string};

export type PythonLane = {
  readonly run: (request: Omit<PythonRunRequest, 'id'>) => Promise<PythonResult>;
  /**
   * Ends the Worker when it is running `cellName`, as a cell that never ends needs, which fails that
   * run. False when it runs another cell or none.
   */
  readonly stop: (cellName: string) => boolean;
};

export type LaneEvents = {
  /** A cell's printing, in batches, with how many older lines each left out. */
  readonly onLog: (cellName: string, entries: readonly PythonLogEntry[], omitted: number) => void;
  /**
   * The Worker ended, so every Python cell's objects went with it. `endedBy` is the cell running as it
   * ended, which ended it.
   */
  readonly onEnd: (endedBy: string | undefined) => void;
};

/*
 * Constants.
 */

const STOPPED_MESSAGE = 'This cell was stopped before it finished. Python starts afresh for the next run.';

const CRASHED_MESSAGE = 'Python stopped unexpectedly';

const RESTART_HINT = 'It starts afresh for the next run.';

/** A name Python can share, which a module can export as it is. */
const IDENTIFIER_PATTERN = /^[\p{ID_Start}_][\p{ID_Continue}]*$/u;

/*
 * Schemas.
 */

const idSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(1));

const errorSchema = v.pipe(v.string(), v.maxLength(MAX_ERROR_LENGTH));

const logEntrySchema = v.strictObject({
  level: v.picklist(['log', 'error']),
  text: v.pipe(v.string(), v.maxLength(MAX_LOG_ENTRY_LENGTH))
});

const sharedNameSchema = v.pipe(v.string(), v.regex(IDENTIFIER_PATTERN));

/**
 * A Python cell's code can post from the Worker as the runner does, so the runtime reads every reply
 * through this before it trusts one.
 */
const pythonReplySchema = v.variant('type', [
  v.strictObject({
    type: v.literal('log'),
    cellName: v.string(),
    entries: v.pipe(v.array(logEntrySchema), v.maxLength(MAX_LOG_ENTRIES)),
    omitted: v.pipe(v.number(), v.safeInteger(), v.minValue(0))
  }),
  v.strictObject({
    type: v.literal('finished'),
    id: idSchema,
    exports: v.record(sharedNameSchema, v.unknown()),
    code: v.record(sharedNameSchema, v.string())
  }),
  /** `isFatal` when Pyodide can't go on, so the Worker must end. */
  v.strictObject({type: v.literal('failed'), id: idSchema, error: errorSchema, isFatal: v.boolean()}),
  /** Pyodide failed past recovery from an error no code caught, as one a cell's task threw. */
  v.strictObject({type: v.literal('fatal'), error: errorSchema})
]);

/*
 * Inferred types.
 */

export type PythonLogEntry = v.InferOutput<typeof logEntrySchema>;

export type PythonReply = v.InferOutput<typeof pythonReplySchema>;

/** @sideEffect The lane starts its Worker on its first run. */
export function createPythonLane(events: LaneEvents): PythonLane {
  const state: {worker: Worker | undefined; nextId: number; tail: Promise<unknown>} = {
    worker: undefined,
    nextId: 1,
    tail: Promise.resolve()
  };
  const pending = new Map<
    number,
    {readonly cellName: string; readonly resolve: (result: PythonResult) => void}
  >();

  /** @sideEffect Ends the Worker, fails every run it owes with `error`, and says so. */
  const end = (stopped: Worker, error: string): void => {
    if (state.worker !== stopped) {
      return;
    }
    state.worker = undefined;
    stopped.terminate();
    const endedBy = [...pending.values()][0]?.cellName;
    for (const waiting of pending.values()) {
      waiting.resolve({kind: 'failed', error});
    }
    pending.clear();
    events.onEnd(endedBy);
  };

  const settle = (id: number, result: PythonResult): void => {
    pending.get(id)?.resolve(result);
    pending.delete(id);
  };

  const answer = (worker: Worker, reply: PythonReply): void => {
    const handlers: {
      readonly [Type in PythonReply['type']]: (reply: Extract<PythonReply, {readonly type: Type}>) => void;
    } = {
      log: ({cellName, entries, omitted}) => events.onLog(cellName, entries, omitted),
      finished: ({id, exports, code}) => settle(id, {kind: 'finished', exports, code}),
      failed: ({id, error, isFatal}) => {
        if (isFatal) {
          end(worker, error);
          return;
        }
        settle(id, {kind: 'failed', error});
      },
      fatal: ({error}) => end(worker, error)
    };
    // TypeScript can't tie each handler to its reply type through the lookup.
    (handlers[reply.type] as (reply: PythonReply) => void)(reply);
  };

  /** A reply the runtime can't read still ends its run, so the cell never waits for good. */
  const refuse = (data: unknown, issue: string): void => {
    const id = readReplyId(data);
    if (id !== undefined) {
      settle(id, {kind: 'failed', error: `Python sent a result the runtime can't read: ${issue}`});
    }
  };

  const readWorker = (): Worker => {
    if (state.worker !== undefined) {
      return state.worker;
    }
    const started = new Worker(new URL('./pythonWorker.ts', import.meta.url), {type: 'module'});
    state.worker = started;
    // An error nothing in the Worker caught, or a Worker that never started, answers nothing, which
    // would leave its cell running for good.
    started.addEventListener('error', event => {
      event.preventDefault();
      end(started, describeCrash(event.message));
    });
    started.addEventListener('messageerror', () => end(started, describeCrash(undefined)));
    started.addEventListener('message', (event: MessageEvent<unknown>) => {
      const parsed = v.safeParse(pythonReplySchema, event.data);
      if (parsed.success) {
        answer(started, parsed.output);
      } else {
        refuse(event.data, parsed.issues[0].message);
      }
    });
    return started;
  };

  const runNow = (request: Omit<PythonRunRequest, 'id'>): Promise<PythonResult> =>
    new Promise(resolve => {
      const id = state.nextId;
      state.nextId += 1;
      pending.set(id, {cellName: request.cellName, resolve});
      readWorker().postMessage({...request, id} satisfies PythonRunRequest);
    });

  return {
    run: request => {
      const result = state.tail.then(() => runNow(request));
      state.tail = result;
      return result;
    },
    stop: cellName => {
      const isRunning = [...pending.values()].some(waiting => waiting.cellName === cellName);
      if (state.worker === undefined || !isRunning) {
        return false;
      }
      end(state.worker, STOPPED_MESSAGE);
      return true;
    }
  };
}

/*
 * Helpers.
 */

function readReplyId(data: unknown): number | undefined {
  const id = (data as {readonly id?: unknown} | undefined)?.id;
  return typeof id === 'number' ? id : undefined;
}

function describeCrash(reason: string | undefined): string {
  const because = reason === undefined || reason === '' ? '' : ` (${reason})`;
  return `${CRASHED_MESSAGE}${because}. ${RESTART_HINT}`.slice(0, MAX_ERROR_LENGTH);
}
