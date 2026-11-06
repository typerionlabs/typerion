/*
 * Notebook code runs on the sandbox origin and can post anything, so each side parses every message it
 * receives before it reads one.
 */

import * as v from 'valibot';

/*
 * Constants.
 */

/** Tags Typerion's own messages, so unrelated `postMessage` traffic is ignored. */
export const RUNTIME_CHANNEL = 'typerion-runtime';

export const PARENT_ORIGIN_PARAM = 'parent';

/**
 * The caps on what a message holds, which the runtime keeps to. A message past them is forged, and the
 * host drops it before it reads further.
 */
export const MAX_TEXT_LENGTH = 1000;

export const MAX_ERROR_LENGTH = 20_000;

export const MAX_EXPORTS = 1000;

/*
 * Schemas.
 */

const channelSchema = v.literal(RUNTIME_CHANNEL);

const runIdSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

const textSchema = v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH));

const errorSchema = v.pipe(v.string(), v.maxLength(MAX_ERROR_LENGTH));

const runCellSchema = v.strictObject({name: textSchema, javascript: v.string()});

export const hostMessageSchema = v.strictObject({
  channel: channelSchema,
  type: v.literal('run'),
  runId: runIdSchema,
  cells: v.array(runCellSchema)
});

/** An exported value as one short line, since a function or a class instance can't cross `postMessage`. */
const exportPreviewSchema = v.strictObject({name: textSchema, preview: textSchema});

/** The length is checked first, so a forged list of millions costs nothing to refuse. */
const exportsSchema = v.pipe(
  v.custom<readonly unknown[]>(input => Array.isArray(input) && input.length <= MAX_EXPORTS),
  v.array(exportPreviewSchema)
);

export const runtimeMessageSchema = v.variant('type', [
  v.strictObject({channel: channelSchema, type: v.literal('ready')}),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('cell-started'),
    runId: runIdSchema,
    name: textSchema
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('cell-finished'),
    runId: runIdSchema,
    name: textSchema,
    durationMs: v.number(),
    exports: exportsSchema
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('cell-failed'),
    runId: runIdSchema,
    name: textSchema,
    durationMs: v.number(),
    error: errorSchema
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('cell-skipped'),
    runId: runIdSchema,
    name: textSchema,
    blockedBy: textSchema
  }),
  v.strictObject({channel: channelSchema, type: v.literal('run-finished'), runId: runIdSchema}),
  v.strictObject({channel: channelSchema, type: v.literal('uncaught'), error: errorSchema})
]);

/*
 * Inferred types.
 */

export type RunCell = v.InferOutput<typeof runCellSchema>;

export type HostMessage = v.InferOutput<typeof hostMessageSchema>;

/**
 * Every cell of a run gets a `cell-started`, then a `cell-finished` or `cell-failed`, or a `cell-skipped`
 * alone when a cell it imports didn't finish. `uncaught` is an error thrown outside a run, as by an
 * effect or a timer.
 */
export type RuntimeMessage = v.InferOutput<typeof runtimeMessageSchema>;
