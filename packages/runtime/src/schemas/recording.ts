import * as v from 'valibot';

import {recordedControlDescriptorsSchema} from '#/schemas/controls.ts';
import {recordedDisplayValueSchema} from '#/schemas/displays.ts';
import {MAX_FRAME_HEIGHT} from '#/schemas/limits.ts';
import {cellTextValuesSchema, MAX_ERROR_LENGTH, pageTextSchema} from '#/schemas/messages.ts';
import {
  exportsSchema,
  legendEntriesSchema,
  logEntrySchema,
  MAX_LOG_ENTRIES,
  textSchema
} from '#/schemas/outputValues.ts';
import {tableDisplaySchema} from '#/schemas/tables.ts';

/*
 * Types.
 */

/** The caller associates these observations with this exact fresh runtime's source and styles. */
export type RecordedViewIdentity = {
  readonly notebookHash: string;
  readonly frameCssHash: string;
  readonly cellNames: ReadonlySet<string>;
};

export type RecordedViewSnapshot = {
  readonly version: typeof RECORDED_VIEW_VERSION;
  readonly notebookHash: string;
  readonly frameCssHash: string;
  readonly cells: ReadonlyMap<string, RecordedCellSnapshot>;
  readonly omitted: readonly string[];
};

/*
 * Constants.
 */

export const RECORDED_VIEW_VERSION = 1;

const SHA_256_HEX_PATTERN = /^[0-9a-f]{64}$/;

/*
 * Schemas.
 */

export const recordedHashSchema = v.pipe(v.string(), v.regex(SHA_256_HEX_PATTERN));

const countSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

/** A measured box is a layout observation, not proof that arbitrary authored work has settled. */
const frameSizeSchema = v.strictObject({
  width: v.pipe(v.number(), v.finite(), v.minValue(Number.MIN_VALUE)),
  height: v.pipe(v.number(), v.finite(), v.minValue(0), v.maxValue(MAX_FRAME_HEIGHT))
});

export const recordedCellSizingSchema = v.pipe(
  v.strictObject({view: v.optional(frameSizeSchema), display: v.optional(frameSizeSchema)}),
  v.check(sizing => sizing.view !== undefined || sizing.display !== undefined)
);

/** A cell retains the same bounded newest log entries as the live page, not merely one wire batch. */
const recordedLogsSchema = v.pipe(
  v.custom<readonly unknown[]>(input => Array.isArray(input) && input.length <= MAX_LOG_ENTRIES),
  v.array(logEntrySchema),
  v.readonly()
);

const commonCellEntries = {
  logs: recordedLogsSchema,
  omittedLogs: countSchema,
  text: v.optional(v.pipe(cellTextValuesSchema, v.readonly())),
  legend: v.optional(v.pipe(legendEntriesSchema, v.readonly())),
  caption: v.optional(pageTextSchema),
  readout: v.optional(pageTextSchema),
  sizing: v.optional(recordedCellSizingSchema)
} as const;

export const recordedCellSnapshotSchema = createCellSchema(recordedDisplayValueSchema);

const serializedDisplaySchema = v.variant('kind', [
  v.strictObject({kind: v.literal('figure'), hash: recordedHashSchema}),
  v.omit(tableDisplaySchema, ['tableId'])
]);

const serializedCellSchema = createCellSchema(serializedDisplaySchema);

export const serializedRecordedViewSchema = v.strictObject({
  version: v.literal(RECORDED_VIEW_VERSION),
  notebookHash: recordedHashSchema,
  frameCssHash: recordedHashSchema,
  cells: v.pipe(v.array(v.strictTuple([textSchema, serializedCellSchema])), v.readonly()),
  omitted: v.pipe(v.array(textSchema), v.readonly())
});

/*
 * Inferred types.
 */

export type RecordedCellSnapshot = Readonly<v.InferOutput<typeof recordedCellSnapshotSchema>>;

export type RecordedCellSizing = Readonly<v.InferOutput<typeof recordedCellSizingSchema>>;

export type SerializedRecordedView = v.InferOutput<typeof serializedRecordedViewSchema>;

/*
 * Helpers.
 */

function createCellSchema<TDisplay extends v.GenericSchema>(display: TDisplay) {
  return v.variant('status', [
    v.strictObject({
      ...commonCellEntries,
      status: v.literal('finished'),
      exports: v.pipe(exportsSchema, v.readonly()),
      controls: v.pipe(recordedControlDescriptorsSchema, v.readonly()),
      display: v.optional(display)
    }),
    v.strictObject({
      ...commonCellEntries,
      status: v.literal('failed'),
      error: v.pipe(v.string(), v.maxLength(MAX_ERROR_LENGTH)),
      controls: v.optional(v.pipe(recordedControlDescriptorsSchema, v.readonly())),
      waitingForFile: v.optional(textSchema)
    }),
    v.strictObject({
      ...commonCellEntries,
      status: v.literal('skipped'),
      blockedBy: textSchema,
      waitingForFile: v.optional(textSchema)
    })
  ]);
}
