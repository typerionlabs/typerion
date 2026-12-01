import type {TextCitation} from '#/cells/textPlaceholders.ts';

/*
 * Types.
 */

export type TextValueKey = {readonly expression: string; readonly occurrence: number};
export type MathDrawing = {
  readonly html: string;
  readonly expressions: readonly TextValueKey[];
  readonly valuePrefix: string;
};
export type TextSlot =
  | {readonly value: TextValueKey}
  | {readonly citations: readonly TextCitation[]}
  | {readonly noteReference: string; readonly occurrence: number}
  | {
      readonly attribute: {
        readonly name: 'href' | 'src' | 'alt' | 'title';
        readonly parts: readonly (string | TextValueKey)[];
      };
    }
  | {
      readonly diagram: {
        readonly language: 'mermaid' | 'dot';
        readonly parts: readonly (string | TextValueKey)[];
        readonly problem?: string;
      };
    }
  | {
      readonly formula: MathDrawing;
      readonly textParts: readonly (string | TextValueKey)[];
      readonly isStale: boolean;
      readonly problem?: string;
    }
  | {readonly formulaError: string};

export type PreparedTextMark = (
  | {readonly kind: 'citation'; readonly citation: TextCitation}
  | {
      readonly kind: 'note-reference';
      readonly id: string;
      readonly occurrence: number;
      readonly from: number;
      readonly to: number;
    }
  | {
      readonly kind: 'note-definition';
      readonly definitionIndex: number;
      readonly from: number;
      readonly to: number;
      readonly idFrom: number;
      readonly idTo: number;
    }
) & {readonly withinNote?: number};

/** Serializable trusted renderer output, never notebook-provided HTML or unchecked notebook metadata. */
export type PreparedTextTemplate = {
  readonly source: string;
  readonly expressions: readonly string[];
  readonly html: string;
  readonly slots: readonly TextSlot[];
  readonly marks: readonly PreparedTextMark[];
  readonly notes: readonly {readonly id: string; readonly html: string}[];
  /** JSON keeps failed positions as `null`, preserving formula ordinals across transport. */
  readonly formulas: readonly (MathDrawing | null)[];
  readonly headings?: readonly string[];
};

export type TextProblem = {
  readonly from: number;
  readonly to: number;
  readonly line: number;
  readonly column: number;
  readonly severity: 'error' | 'warning';
  readonly code: string;
  readonly message: string;
  readonly isTypeError: false;
};

export type HeadingSlot =
  | {readonly value: TextValueKey}
  | {readonly attribute: {readonly name: string; readonly parts: readonly (string | TextValueKey)[]}}
  | {readonly formulaError: string}
  | {readonly formula: MathDrawing}
  | {readonly noteReference: string}
  | {readonly citations: readonly {readonly key: string}[]}
  | {readonly diagram: unknown};

export type HeadingTemplate = {
  readonly html: string;
  readonly notes: readonly {readonly id: string; readonly html: string}[];
  readonly slots: readonly HeadingSlot[];
};
