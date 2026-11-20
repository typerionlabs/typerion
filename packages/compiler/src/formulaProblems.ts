/*
 * The formulas in text cells that won't draw. Each is an error under the command KaTeX stopped at, in
 * KaTeX's words. A cell's formulas are found without KaTeX, which loads only once there is one.
 */

import type {Cell} from '@typerionlabs/format';
import {splitTextCell} from '@typerionlabs/format/cells';
import type {TextPlaceholder, TextSegment} from '@typerionlabs/format/cells';

import type {SourceProblem} from '#/types/compile.ts';

/*
 * Types.
 */

type TextFormula = Extract<TextSegment, {readonly math: unknown}>['math'];

// `offset` places a note's formula in the cell. A note draws a live value as its own `${…}` text.
type PlacedFormula = {readonly formula: TextFormula; readonly offset: number; readonly isInNote: boolean};

type PartSpan = {
  readonly part: string | TextPlaceholder;
  readonly tex: number;
  readonly texEnd: number;
  readonly source: number;
  readonly sourceEnd: number;
};

/*
 * Constants.
 */

/** A formula that won't draw, which a reader sees as its TeX. It shows, and its cell still runs. */
export const BROKEN_FORMULA_CODE = 'formula-unreadable';

/** What a live value is checked as: text in its slot, as the page draws it. */
const VALUE_STAND_IN = String.raw`\htmlClass{live-value}{\text{0}}`;

/** The command or character an error points at, which the underline covers. */
const ERROR_TOKEN = /\\[A-Za-z]+|[\s\S]/y;

/*
 * Helpers.
 */

/**
 * Each text cell formula that won't draw, checked with the options the page draws it with.
 * @sideEffect Loads KaTeX when a text cell holds a formula.
 */
export async function computeFormulaProblems(
  cells: readonly Pick<Cell, 'name' | 'language' | 'source'>[]
): Promise<readonly SourceProblem[]> {
  const found = cells
    .filter(cell => cell.language === 'md')
    .flatMap(cell => listFormulas(cell.source).map(placed => ({cell, placed})));
  if (found.length === 0) {
    return [];
  }
  const {checkMath} = await import('@typerionlabs/format/formulas');
  return found.flatMap(({cell, placed}) => {
    const stands = placed.formula.parts.map(part => writeTexPart(part, placed.isInNote));
    const problem = checkMath(stands.join(''), placed.formula.mode);
    if (problem === undefined) {
      return [];
    }
    const from = mapTexOffset(placed, stands, problem.offset);
    ERROR_TOKEN.lastIndex = from;
    const token = ERROR_TOKEN.exec(cell.source)?.[0] ?? '';
    const texTo = placed.offset + placed.formula.texTo;
    const to = Math.min(from + Math.max(token.length, 1), Math.max(texTo, from + 1));
    return [
      {
        cell: cell.name,
        span: {from, to},
        severity: 'error',
        code: BROKEN_FORMULA_CODE,
        message: `This formula will not draw: ${problem.message}`
      }
    ];
  });
}

/** The cell's formulas, in its prose and in its notes, with each note's offset into the source. */
function listFormulas(source: string): readonly PlacedFormula[] {
  return splitTextCell(source).flatMap((segment): readonly PlacedFormula[] => {
    if ('math' in segment) {
      return [{formula: segment.math, offset: 0, isInNote: false}];
    }
    if (!('noteDefinition' in segment)) {
      return [];
    }
    const {content, contentFrom} = segment.noteDefinition;
    return splitTextCell(content).flatMap(part =>
      'math' in part ? [{formula: part.math, offset: contentFrom, isInNote: true}] : []
    );
  });
}

function writeTexPart(part: string | TextPlaceholder, isInNote: boolean): string {
  if (typeof part === 'string') {
    return part;
  }
  return isInNote ? `\${${part.expression}}` : VALUE_STAND_IN;
}

/**
 * Where an offset in the checked TeX falls in the cell's source. A live value checks as a stand-in of
 * another length, so an offset inside one points at the value.
 */
function mapTexOffset(
  placed: PlacedFormula,
  stands: readonly string[],
  texOffset: number | undefined
): number {
  const {formula, offset} = placed;
  const texTo = offset + formula.texTo;
  if (texOffset === undefined) {
    return offset + formula.texFrom;
  }
  const spans = formula.parts.reduce<readonly PartSpan[]>((walked, part, index) => {
    const tex = walked.at(-1)?.texEnd ?? 0;
    const source = walked.at(-1)?.sourceEnd ?? offset + formula.texFrom;
    const sourceEnd = typeof part === 'string' ? source + part.length : offset + part.to;
    return [...walked, {part, tex, texEnd: tex + (stands[index]?.length ?? 0), source, sourceEnd}];
  }, []);
  const span = spans.find(candidate => texOffset < candidate.texEnd);
  if (span === undefined) {
    return Math.min(spans.at(-1)?.sourceEnd ?? texTo, texTo);
  }
  if (typeof span.part !== 'string') {
    return offset + span.part.from;
  }
  return Math.min(span.source + (texOffset - span.tex), texTo);
}
