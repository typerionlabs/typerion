import type {Cell} from '@typerionlabs/format';
import {recordedCellSizingSchema} from '@typerionlabs/runtime/recording';
import type {RecordedCellSizing} from '@typerionlabs/runtime/recording';
import * as v from 'valibot';

import {readLocal, writeLocal} from '#/lib/localStorage.ts';

/*
 * Types.
 */

/** Which frame a height belongs to, on which page, in which mode, at which column width. */
export type FrameHeightPlace = {
  readonly kind: 'view' | 'display';
  readonly mode: 'edit' | 'read';
  readonly page: string;
  readonly cellName: string;
  readonly columnWidth: number;
};

/*
 * Constants.
 */

/** Every height lives in one entry, so the cap below bounds the whole of it. */
const STORAGE_KEY = 'typerion:frame-heights';

/** A reader of many notebooks keeps the heights of the frames they met most recently, and no more. */
const MAX_HEIGHTS = 200;

/** Widths this close draw a frame at nearly the same height. */
const WIDTH_BUCKET_PX = 50;

/** Copies retain their recorded layout even when a cell has not drawn before the next reload. */
const COPIED_SIZING_KEY = 'typerion:copied-sizing';

/*
 * Schemas.
 */

const heightsSchema = v.record(
  v.string(),
  v.strictObject({
    height: v.pipe(v.number(), v.finite(), v.minValue(0)),
    at: v.pipe(v.number(), v.finite())
  })
);

const copiedSizingSchema = v.record(
  v.string(),
  v.strictObject({sourceKey: v.string(), sizing: recordedCellSizingSchema})
);

/*
 * Inferred types.
 */

type Heights = v.InferOutput<typeof heightsSchema>;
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
  writeLocal(
    COPIED_SIZING_KEY,
    JSON.stringify(Object.fromEntries(Object.entries(entries).slice(-MAX_HEIGHTS)))
  );
}

/**
 * The height a frame last reported at this place, which its box holds as a minimum before it reports,
 * so the page below doesn't jump when it draws.
 */
export function readFrameHeight(place: FrameHeightPlace): number | undefined {
  const height = readHeights()[computeKey(place)]?.height;
  return height !== undefined && height > 0 ? height : undefined;
}

/**
 * Remembers sizes alone, never what a frame shows. A browser that refuses storage just remembers
 * nothing.
 * @sideEffect Writes `localStorage`.
 */
export function rememberFrameHeight(place: FrameHeightPlace, height: number, now: number = Date.now()): void {
  const heights = {...readHeights(), [computeKey(place)]: {height, at: now}};
  const kept = Object.entries(heights)
    .toSorted(([, first], [, second]) => second.at - first.at)
    .slice(0, MAX_HEIGHTS);
  writeLocal(STORAGE_KEY, JSON.stringify(Object.fromEntries(kept)));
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
  const stored = readLocal(COPIED_SIZING_KEY);
  if (stored === undefined) {
    return {};
  }
  const parsed = v.safeParse(copiedSizingSchema, parseJson(stored));
  return parsed.success ? parsed.output : {};
}

function readHeights(): Heights {
  const stored = readLocal(STORAGE_KEY);
  if (stored === undefined) {
    return {};
  }
  const parsed = v.safeParse(heightsSchema, parseJson(stored));
  return parsed.success ? parsed.output : {};
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function computeKey({kind, mode, page, cellName, columnWidth}: FrameHeightPlace): string {
  return JSON.stringify([kind, mode, page, cellName, Math.round(columnWidth / WIDTH_BUCKET_PX)]);
}
