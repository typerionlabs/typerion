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
  /** Authored code, available only to the recorder's conservative saved-picture admission. */
  pictureSource?: {
    readonly cells: readonly {readonly name?: string; readonly language: string; readonly source: string}[];
    readonly hasImports: boolean;
  };
  /** Settles when the recorded run's last cell has reported, set once that run is sent. */
  ran?: Promise<void>;
  /**
   * Leaves out of the record every cell running now, and each cell its failure holds back, so a reader's
   * own run decides what they see. A recorder that refuses a request the cells made calls it before it
   * answers, while the cell that asked is still waiting. Set with `ran`.
   */
  leaveOutRunning?: () => void;
  /**
   * Closes the recording with each frame's measured sizing, by cell, and answers the record with its
   * figures as files by hash.
   */
  finish?: (sizing: readonly (readonly [string, RecordedCellSizing])[]) => Promise<RecordedPage>;
};

/**
 * A page's record as it crosses out of the page: its manifest, each figure's file by its hash, and the
 * cells it left out because they started and never finished, in notebook order. A cell waiting behind
 * one is left out too, and isn't stuck itself.
 */
export type RecordedPage = {
  readonly manifest: SerializedRecordedView;
  readonly assets: readonly (readonly [string, string])[];
  readonly stuck: readonly string[];
};

/*
 * Constants.
 */

/** The window property a recorder sets. */
export const PAGE_RECORDER = '__typerionRecorder';
