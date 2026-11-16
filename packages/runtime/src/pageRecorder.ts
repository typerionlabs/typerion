/*
 * What a recorder and the reader page it drives share. The recorder leaves an empty object on the
 * window before the page's scripts run, and the page fills it in once it has sent its run. Types and a
 * name alone, so a page that is never recorded loads nothing for it.
 */

import type {RecordedCellSizing, SerializedRecordedView} from '#/schemas/recording.ts';

/*
 * Types.
 */

export type PageRecorder = {
  /** Settles when the recorded run's last cell has reported, set once that run is sent. */
  ran?: Promise<void>;
  /**
   * Closes the recording with each frame's measured sizing, by cell, and answers the record with its
   * figures as files by hash.
   */
  finish?: (sizing: readonly (readonly [string, RecordedCellSizing])[]) => Promise<RecordedPage>;
};

/** A page's record as it crosses out of the page: its manifest, and each figure's file by its hash. */
export type RecordedPage = {
  readonly manifest: SerializedRecordedView;
  readonly assets: readonly (readonly [string, string])[];
};

/*
 * Constants.
 */

/** The window property a recorder sets. */
export const PAGE_RECORDER = '__typerionRecorder';
