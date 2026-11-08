/*
 * Types.
 */

/** A reference's citation key and display metadata. */
export type SourceRecord = {
  readonly key: string;
  readonly authors: readonly string[];
  readonly title: string;
  readonly year?: string;
  readonly venue?: string;
  readonly url?: string;
  readonly doi?: string;
  readonly licence?: string;
  readonly note?: string;
};

/** A diagnostic's UTF-16 span in the original BibTeX source. */
export type BibtexProblem = {
  readonly from: number;
  readonly to: number;
  readonly message: string;
};

export type ParsedBibtex = {
  readonly entries: readonly {
    readonly record: SourceRecord;
    readonly from: number;
    readonly to: number;
    readonly keyFrom: number;
    readonly keyTo: number;
  }[];
  readonly problems: readonly BibtexProblem[];
};
