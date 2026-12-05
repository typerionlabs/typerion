import type {Cell} from '@typerionlabs/format';
import {recordedCellSizingSchema} from '@typerionlabs/runtime/recording';
import type {RecordedCellSizing} from '@typerionlabs/runtime/recording';
import * as v from 'valibot';

import {readLocal, writeLocal} from '#/lib/localStorage.ts';
import type {CellRun} from '#/runStates.ts';

/*
 * Constants.
 */

/** Copies retain their recorded layout even when a cell has not drawn before the next reload. */
const STORAGE_KEY = 'typerion:copied-sizing';
const MAX_SIZINGS = 200;

/*
 * Schemas.
 */

const copiedSizingSchema = v.record(
  v.string(),
  v.strictObject({sourceKey: v.string(), sizing: recordedCellSizingSchema})
);

/*
 * Inferred types.
 */

type CopiedSizing = v.InferOutput<typeof copiedSizingSchema>;

/*
 * Helpers.
 */

/**
 * The source's recorded layout, available while its copy starts its own run.
 * @sideEffect Reads `localStorage`.
 */
export function readCopiedCellSizing(
  sandboxOrigin: string,
  cell: Pick<Cell, 'name' | 'source' | 'language'> & {readonly shell?: Cell['shell']}
): RecordedCellSizing | undefined {
  const recorded = readCopiedSizing()[JSON.stringify([sandboxOrigin, cell.name])];
  return recorded?.sourceKey === computeSizingSourceKey(cell) ? recorded.sizing : undefined;
}

/** @sideEffect Reads copied layout only for drawings without their own recorded sizing. */
export function readPendingCopiedSizing(
  sandboxOrigin: string,
  cell: Pick<Cell, 'name' | 'source' | 'language'> & {readonly shell?: Cell['shell']},
  run: Pick<CellRun, 'sizing' | 'display'>
): RecordedCellSizing | undefined {
  const shouldReadViewSizing = cell.shell !== undefined && run.sizing?.view === undefined;
  const shouldReadFigureSizing =
    run.display !== undefined && run.display.kind !== 'table' && run.sizing?.display === undefined;
  if (!shouldReadViewSizing && !shouldReadFigureSizing) {
    return undefined;
  }
  return readCopiedCellSizing(sandboxOrigin, cell);
}

/** @sideEffect Writes bounded layout hints and their source identities to `localStorage`. */
export function rememberCopiedCellSizing(
  sandboxOrigin: string,
  cell: Pick<Cell, 'name' | 'source' | 'language'> & {readonly shell?: Cell['shell']},
  sizing: RecordedCellSizing
): void {
  const key = JSON.stringify([sandboxOrigin, cell.name]);
  const entries = {...readCopiedSizing()};
  delete entries[key];
  entries[key] = {sourceKey: computeSizingSourceKey(cell), sizing};
  writeLocal(STORAGE_KEY, JSON.stringify(Object.fromEntries(Object.entries(entries).slice(-MAX_SIZINGS))));
}

/** Companion fences change a custom view's layout even when its script stays the same. */
function computeSizingSourceKey({
  language,
  source,
  shell
}: Pick<Cell, 'source' | 'language'> & {readonly shell?: Cell['shell']}): string {
  return JSON.stringify([language, source, shell?.html, shell?.css]);
}

/** @sideEffect Reads `localStorage`. */
function readCopiedSizing(): CopiedSizing {
  const stored = readLocal(STORAGE_KEY);
  if (stored === undefined) {
    return {};
  }
  try {
    const parsed = v.safeParse(copiedSizingSchema, JSON.parse(stored));
    return parsed.success ? parsed.output : {};
  } catch {
    return {};
  }
}
