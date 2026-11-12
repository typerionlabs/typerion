/*
 * What the host page keeps of a run, in plain data that crosses from the browser to Node as it is: each
 * cell's logs and how it ended, and anything thrown outside a cell.
 */

import type {LogLevel, RunCell, RuntimeMessage} from '@typerionlabs/runtime';

/*
 * Types.
 */

/**
 * The package a failed cell couldn't load or install, as the runtime named it: an npm package, a Python
 * module as the code imports it, or a CRAN package.
 */
export type MissingPackage = NonNullable<Extract<RuntimeMessage, {readonly type: 'cell-failed'}>['package']>;

export type RunEvent =
  | {
      readonly type: 'cell-log';
      readonly name: string;
      readonly entries: readonly {readonly level: LogLevel; readonly text: string}[];
      readonly omitted: number;
    }
  | {
      readonly type: 'cell-finished';
      readonly name: string;
      readonly durationMs: number;
      readonly exports: readonly {readonly name: string; readonly preview: string}[];
      /** The kind of figure the cell shows, such as `vega-lite` or `table`, if any. */
      readonly display: string | undefined;
    }
  | {
      readonly type: 'cell-failed';
      readonly name: string;
      readonly durationMs: number;
      readonly error: string;
      readonly package: MissingPackage | null;
    }
  | {readonly type: 'cell-skipped'; readonly name: string; readonly blockedBy: string}
  | {readonly type: 'uncaught'; readonly error: string};

/** What Node hands the page to run, as plain data. */
export type PageRun = {
  readonly sandboxOrigin: string;
  readonly cells: readonly RunCell[];
  readonly moduleUrlByPackage: readonly (readonly [string, string])[];
  /** The lock's `[data]` table, so the sandbox tells a listed file from an unlisted one. */
  readonly files: Readonly<Record<string, string>>;
};

/** Where the host page keeps a run's events and whether it's over, on `window`, for Node to read. */
export type RunWindow = {
  typerionRun?: (run: PageRun) => void;
  typerionEvents?: RunEvent[];
  typerionDone?: boolean;
};

/*
 * Constants.
 */

/** The run's words for a runtime that can't read its host, which here means a broken install. */
const VERSION_MISMATCH =
  "This install's runtime and its pages are from different versions, so cells can't run. Reinstall `@typerionlabs/run`, or rebuild it if you run it from a checkout.";

/*
 * Helpers.
 */

/** What the CLI keeps of a runtime message, or `undefined` for one it doesn't report. */
export function toRunEvent(message: RuntimeMessage): RunEvent | undefined {
  switch (message.type) {
    case 'cell-log':
      return {type: 'cell-log', name: message.name, entries: message.entries, omitted: message.omitted};
    case 'cell-finished':
      return {
        type: 'cell-finished',
        name: message.name,
        durationMs: message.durationMs,
        exports: message.exports.map(entry => ({name: entry.name, preview: entry.preview})),
        display: message.display?.kind
      };
    case 'cell-failed':
      return {
        type: 'cell-failed',
        name: message.name,
        durationMs: message.durationMs,
        error: message.error,
        package: message.package ?? null
      };
    case 'cell-skipped':
      return {type: 'cell-skipped', name: message.name, blockedBy: message.blockedBy};
    case 'uncaught':
      return {
        type: 'uncaught',
        error: message.cause === 'unreadable-host-message' ? VERSION_MISMATCH : message.error
      };
    default:
      return undefined;
  }
}

/** Whether `message` ends the run `runId`: its finish, or a runtime that can't read the run at all. */
export function checkEndsRun(message: RuntimeMessage, runId: number | undefined): boolean {
  if (message.type === 'uncaught') {
    return message.cause === 'unreadable-host-message';
  }
  return message.type === 'run-finished' && message.runId === runId;
}
