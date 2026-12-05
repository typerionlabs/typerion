import * as v from 'valibot';

import {recordedControlDescriptorsSchema} from '#/schemas/controls.ts';
import {
  deferredRecordedFigureSchema,
  recordedDisplayValueSchema,
  recordedTableDisplaySchema
} from '#/schemas/displays.ts';
import {MAX_FRAME_HEIGHT} from '#/schemas/limits.ts';
import {cellTextValuesSchema, MAX_ERROR_LENGTH, pageTextSchema} from '#/schemas/messages.ts';
import {
  exportsSchema,
  legendEntriesSchema,
  logEntrySchema,
  MAX_LOG_ENTRIES,
  textSchema
} from '#/schemas/outputValues.ts';
import {recordedHashSchema} from '#/schemas/recordedAssets.ts';

/*
 * Types.
 */

/**
 * What a page records against and reads a record against: its notebook's source, the frames it draws
 * with, and its cells' names.
 */
export type RecordedViewIdentity = {
  readonly notebookHash: string;
  readonly frameCssHash: string;
  readonly cellNames: ReadonlySet<string>;
  /** Cells whose visible runtime output needs recording. Absent means every named cell. */
  readonly expectedCellNames?: ReadonlySet<string>;
};

export type RecordedViewSnapshot = {
  readonly version: typeof RECORDED_VIEW_VERSION;
  readonly notebookHash: string;
  readonly frameCssHash: string;
  readonly cells: ReadonlyMap<string, RecordedCellSnapshot>;
  readonly omitted: readonly string[];
  /** Visible figures that never reported a completed drawing during recording. */
  readonly unfinishedOutputs?: readonly string[] | undefined;
  /** Original prose image dimensions after decoding, including EXIF orientation. */
  readonly images?:
    | readonly {readonly src: string; readonly width: number; readonly height: number}[]
    | undefined;
};

/** A record a page can show, beside how its frame heights stand. */
export type RecordedViewReading = {
  readonly snapshot: RecordedViewSnapshot;
  /**
   * Whether the record's frame heights were measured with the frames the page now draws with, or with
   * `other` frames, older or newer. Only those heights depend on the frames, and a near height still
   * holds a frame's place better than none, so a page shows the record either way. `other` tells its
   * owner to record the page again when convenient.
   */
  readonly frames: 'current' | 'other';
};

/*
 * Constants.
 */

export const RECORDED_VIEW_VERSION = 2;

/** As wide as a frame's column gets on an 8K screen, in CSS pixels. Past it the last piece holds. */
const MAX_SIZING_WIDTH = 7680;

/** A frame's fit against width needs a piece where its content stops scaling; a few cover any figure. */
const MAX_SIZING_PIECES = 16;

/** The most a frame's height changes per pixel of width, as a figure that keeps its shape tall does. */
const MAX_SIZING_SLOPE = 10;

/*
 * Schemas.
 */

const countSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

/**
 * One straight run of a frame's height against its column's width: from `fromWidth` on, `height` plus
 * `slope` pixels for every pixel wider. Numbers alone, since a page turns them into its own styles.
 */
const sizingPieceSchema = v.strictObject({
  fromWidth: v.pipe(v.number(), v.finite(), v.minValue(0), v.maxValue(MAX_SIZING_WIDTH)),
  height: v.pipe(v.number(), v.finite(), v.minValue(0), v.maxValue(MAX_FRAME_HEIGHT)),
  slope: v.pipe(v.number(), v.finite(), v.minValue(-MAX_SIZING_SLOPE), v.maxValue(MAX_SIZING_SLOPE))
});

/**
 * A measured frame's height at every width, as pieces in order of `fromWidth`. Each stays within a
 * frame's height up to where the next takes over, so no width reads as a box no frame could have.
 */
const frameSizingSchema = v.pipe(
  v.array(sizingPieceSchema),
  v.minLength(1),
  v.maxLength(MAX_SIZING_PIECES),
  v.check(
    pieces => checkIsOrderedWithinFrame(pieces),
    "A sizing runs in order of width, within a frame's height."
  ),
  v.readonly()
);

export const recordedCellSizingSchema = v.pipe(
  v.strictObject({view: v.optional(frameSizingSchema), display: v.optional(frameSizingSchema)}),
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
  viewImage: deferredRecordedFigureSchema.entries.image,
  sizing: v.optional(recordedCellSizingSchema)
} as const;

/** A read record may leave a figure's drawing in its file, for its page to load apart. */
export const recordedCellSnapshotSchema = createCellSchema(
  v.variant('kind', [...recordedDisplayValueSchema.options, deferredRecordedFigureSchema])
);

const serializedDisplaySchema = v.variant('kind', [
  v.pick(deferredRecordedFigureSchema, ['kind', 'hash', 'image', 'native', 'legendPick']),
  recordedTableDisplaySchema
]);

const serializedCellSchema = createCellSchema(serializedDisplaySchema);

const recordedImagesSchema = v.pipe(
  v.array(
    v.strictObject({
      src: v.pipe(v.string(), v.maxLength(2 * 1024 * 1024)),
      width: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(32768)),
      height: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(32768))
    })
  ),
  v.maxLength(256),
  v.readonly()
);

export const serializedRecordedViewSchema = v.strictObject({
  version: v.literal(RECORDED_VIEW_VERSION),
  notebookHash: recordedHashSchema,
  frameCssHash: recordedHashSchema,
  cells: v.pipe(v.array(v.strictTuple([textSchema, serializedCellSchema])), v.readonly()),
  omitted: v.pipe(v.array(textSchema), v.readonly()),
  unfinishedOutputs: v.optional(v.pipe(v.array(textSchema), v.readonly())),
  images: v.optional(recordedImagesSchema)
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

function checkIsOrderedWithinFrame(
  pieces: readonly {readonly fromWidth: number; readonly height: number; readonly slope: number}[]
): boolean {
  return pieces.every((piece, index) => {
    const next = pieces[index + 1];
    const endWidth = next?.fromWidth ?? MAX_SIZING_WIDTH;
    const endHeight = piece.height + piece.slope * (endWidth - piece.fromWidth);
    return endWidth > piece.fromWidth && endHeight >= 0 && endHeight <= MAX_FRAME_HEIGHT;
  });
}
