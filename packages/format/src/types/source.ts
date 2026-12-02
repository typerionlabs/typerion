/** A one-based LF line and UTF-16 column in decoded cell source or its file. */
export type SourcePoint = {
  readonly line: number;
  readonly column: number;
};

/** A source range with an exclusive end, using the same coordinates as `SourcePoint`. */
export type SourceRange = SourcePoint & {
  readonly endLine: number;
  readonly endColumn: number;
};

/** A replacement at UTF-16 offsets, with an exclusive end. */
export type SourceEdit = {readonly from: number; readonly to: number; readonly insert: string};
