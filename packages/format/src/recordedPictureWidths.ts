/*
 * Constants.
 */

/**
 * The widths a reader's figure box takes: a phone's, a tablet's and a wide window's, where the column stops
 * growing. A saved picture that isn't native is taken at each, since its drawing may lay itself out again
 * at any width.
 */
export const RECORDED_PICTURE_WIDTHS = [356, 734, 926] as const;

/** How far a box may be from a capture's width for the capture to show, scaled evenly to fit. */
const WIDTH_TOLERANCE = 0.05;

/*
 * Helpers.
 */

/**
 * The width range, as a media or container query, in which the capture taken at `width` shows. A box
 * outside every range shows no saved picture, only the pending form, until the live drawing replaces it.
 */
export function computeRecordedPictureQuery(width: number): string {
  const {minWidth, maxWidth} = computeRecordedPictureRange(width);
  return `(min-width:${minWidth}px) and (max-width:${maxWidth}px)`;
}

/** Whole pixels, so a query never rounds a fractional bound. */
export function computeRecordedPictureRange(width: number): {
  readonly minWidth: number;
  readonly maxWidth: number;
} {
  return {
    minWidth: Math.floor(width * (1 - WIDTH_TOLERANCE)),
    maxWidth: Math.ceil(width * (1 + WIDTH_TOLERANCE))
  };
}
