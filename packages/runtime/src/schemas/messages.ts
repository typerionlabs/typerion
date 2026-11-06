/*
 * Notebook code runs on the sandbox origin and can post anything, so each side parses every message it
 * receives before it reads one.
 */

import * as v from 'valibot';

import {controlDescriptorsSchema, controlIdSchema, controlValueSchema} from '#/schemas/controls.ts';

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

/** Past this many entries the oldest are dropped. */
export const MAX_LOG_ENTRIES = 500;

export const MAX_LOG_ENTRY_LENGTH = 10_000;

/** The most text one batch of a cell's log holds, so a flood of long entries stays a small message. */
export const MAX_LOG_BATCH_LENGTH = 1_000_000;

export const LOG_LEVELS = ['log', 'info', 'warn', 'error', 'debug'] as const;

/** Caps one tick, so a tab back from the background moves clocks by a step, not by the time away. */
export const MAX_TICK_MS = 100;

/*
 * Schemas.
 */

const channelSchema = v.literal(RUNTIME_CHANNEL);

const runIdSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

const textSchema = v.pipe(v.string(), v.maxLength(MAX_TEXT_LENGTH));

const errorSchema = v.pipe(v.string(), v.maxLength(MAX_ERROR_LENGTH));

const runCellSchema = v.strictObject({name: textSchema, javascript: v.string()});

export const hostMessageSchema = v.variant('type', [
  v.strictObject({
    channel: channelSchema,
    type: v.literal('run'),
    runId: runIdSchema,
    cells: v.array(runCellSchema)
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('set-control'),
    cellName: textSchema,
    controlId: controlIdSchema,
    value: controlValueSchema
  }),
  /** Whether a cell is on screen. A clock moves only while its cell is, and every cell starts so. */
  v.strictObject({
    channel: channelSchema,
    type: v.literal('set-visible'),
    cellName: textSchema,
    isVisible: v.boolean()
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('tick'),
    deltaMs: v.pipe(v.number(), v.finite(), v.minValue(0), v.maxValue(MAX_TICK_MS))
  })
]);

/** An exported value as one short line, since a function or a class instance can't cross `postMessage`. */
const exportPreviewSchema = v.strictObject({name: textSchema, preview: textSchema});

/** The length is checked first, so a forged list of millions costs nothing to refuse. */
const exportsSchema = v.pipe(
  v.custom<readonly unknown[]>(input => Array.isArray(input) && input.length <= MAX_EXPORTS),
  v.array(exportPreviewSchema)
);

const logEntrySchema = v.strictObject({
  level: v.picklist(LOG_LEVELS),
  text: v.pipe(v.string(), v.maxLength(MAX_LOG_ENTRY_LENGTH))
});

/** The count and the total length are checked first, so a forged flood costs nothing to refuse. */
const logEntriesSchema = v.pipe(
  v.custom<readonly unknown[]>(input => Array.isArray(input) && input.length <= MAX_LOG_ENTRIES),
  v.array(logEntrySchema),
  v.check(
    entries => entries.reduce((total, entry) => total + entry.text.length, 0) <= MAX_LOG_BATCH_LENGTH,
    'A batch of a log holds at most its cap of text.'
  )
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
    exports: exportsSchema,
    controls: controlDescriptorsSchema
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
  v.strictObject({
    channel: channelSchema,
    type: v.literal('control-changed'),
    name: textSchema,
    controlId: controlIdSchema,
    value: controlValueSchema
  }),
  v.strictObject({
    channel: channelSchema,
    type: v.literal('cell-log'),
    name: textSchema,
    entries: logEntriesSchema,
    omitted: v.pipe(v.number(), v.safeInteger(), v.minValue(0))
  }),
  v.strictObject({channel: channelSchema, type: v.literal('uncaught'), error: errorSchema})
]);

/*
 * Inferred types.
 */

export type RunCell = v.InferOutput<typeof runCellSchema>;

export type HostMessage = v.InferOutput<typeof hostMessageSchema>;

export type LogLevel = (typeof LOG_LEVELS)[number];

/**
 * Every cell of a run gets a `cell-started`, then a `cell-finished` or `cell-failed`, or a `cell-skipped`
 * alone when a cell it imports didn't finish. `uncaught` is an error thrown outside a run, as by an
 * effect or a timer. A cell's log arrives in batches, each before the message that follows it.
 */
export type RuntimeMessage = v.InferOutput<typeof runtimeMessageSchema>;
