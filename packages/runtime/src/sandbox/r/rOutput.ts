/*
 * What webR gives back from a cell's run, read into the lane's terms.
 */

import * as v from 'valibot';

import {readMembers, readRValue} from '#/sandbox/r/rValues.ts';
import type {RFileReturnContext, RJsNode, RPickCache} from '#/sandbox/r/rValues.ts';
import type {LaneLogEntry} from '#/sandbox/workerLane.ts';
import {nativeFileControlsSchema} from '#/schemas/controls.ts';
import type {NativeFileControl} from '#/schemas/controls.ts';

/*
 * Types.
 */

/** One piece of what a run printed, as webR's `captureR` gives it. */
export type RPrinted = {readonly type: string; readonly data: unknown};

/*
 * Constants.
 */

/** A warning's line begins so, which tells it from a message, since R writes both to standard error. */
const WARNING_PREFIX = 'Warning';

/*
 * Helpers.
 */

/**
 * A run's outcome, from the list `.typerion$run` returns: its error, or each shared value, with each
 * that only R can use by its class.
 */
export function readRunOutcome(
  node: RJsNode,
  files?: RFileReturnContext
): (
  | {readonly exports: Readonly<Record<string, unknown>>; readonly code: Readonly<Record<string, string>>}
  | {readonly error: string}
) & {readonly fileControls: readonly NativeFileControl[] | undefined} {
  const members = readMembers(node);
  const fileControls = readFileControls(members.get('fileControls'));
  const error = members.get('error')?.values?.[0];
  if (typeof error === 'string') {
    return {error, fileControls};
  }
  const classes = readMembers(members.get('classes') ?? {type: 'null'});
  const exports: Record<string, unknown> = Object.create(null);
  const code: Record<string, string> = Object.create(null);
  const picks: RPickCache = new Map();
  for (const [name, value] of readMembers(members.get('shared') ?? {type: 'null'})) {
    const read = readRValue(value, 0, files, picks);
    if (read === undefined) {
      code[name] = readClass(classes.get(name));
    } else {
      exports[name] = read.value;
    }
  }
  return {exports, code, fileControls};
}

function readFileControls(node: RJsNode | undefined): readonly NativeFileControl[] | undefined {
  if (node === undefined) {
    return undefined;
  }
  const parsed = v.safeParse(nativeFileControlsSchema, readRValue(node)?.value);
  if (!parsed.success) {
    throw new Error(`R reported an invalid file control: ${parsed.issues[0].message}`);
  }
  return parsed.output;
}

/**
 * What a run printed, as log entries. R writes messages and warnings to standard error, and only a
 * warning's text says which.
 */
export function readPrintedEntries(output: readonly RPrinted[]): readonly LaneLogEntry[] {
  return output.flatMap((entry): LaneLogEntry[] => {
    if (typeof entry.data !== 'string' || (entry.type !== 'stdout' && entry.type !== 'stderr')) {
      return [];
    }
    return [{level: readLevel(entry.type, entry.data), text: entry.data}];
  });
}

function readLevel(stream: 'stdout' | 'stderr', text: string): LaneLogEntry['level'] {
  if (stream === 'stdout') {
    return 'log';
  }
  return text.startsWith(WARNING_PREFIX) ? 'warn' : 'info';
}

function readClass(node: RJsNode | undefined): string {
  const rClass = node?.values?.[0];
  return typeof rClass === 'string' ? rClass : 'object';
}
