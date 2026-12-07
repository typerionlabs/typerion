export {computeRecordedFrameCssHash, computeRecordedSourceHash} from '@typerionlabs/format/recording';

export {createFirstRenderCapture} from '#/recordingCapture.ts';
export type {FirstRenderCapture} from '#/recordingCapture.ts';
export {readRecordedView, serializeRecordedView} from '#/recordingCodec.ts';
export {
  FIGURE_PADDING,
  RECORDED_DRAWING_APPEARANCES,
  RECORDED_DRAWING_WIDTHS
} from '#/schemas/recordedAssets.ts';
export type {RecordedNativeDrawing} from '#/schemas/recordedAssets.ts';
export {recordedCellSizingSchema, recordedCellSnapshotSchema} from '#/schemas/recording.ts';
export type {
  RecordedCellSizing,
  RecordedCellSnapshot,
  RecordedViewIdentity,
  RecordedViewReading,
  RecordedViewSnapshot,
  SerializedRecordedView
} from '#/schemas/recording.ts';
