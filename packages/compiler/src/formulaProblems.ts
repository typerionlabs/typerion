/*
 * The formulas in text cells that won't draw. Each is an error under the command KaTeX stopped at, in
 * KaTeX's words. A cell's formulas are found without KaTeX, which loads only once there is one.
 */

import type {Cell} from '@typerionlabs/format';
import {listTextFormulas, NOTE_VALUE_PROBLEM} from '@typerionlabs/format/cells';
import type {PlacedFormula, TextPlaceholder} from '@typerionlabs/format/cells';

import type {SourceProblem} from '#/types/compile.ts';

/*
 * Types.
 */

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
    .flatMap(cell => listTextFormulas(cell.source).map(placed => ({cell, placed})));
  if (found.length === 0) {
    return [];
  }
  const {checkMath} = await import('@typerionlabs/format/formulas');
  return found.flatMap(({cell, placed}): readonly SourceProblem[] => {
    const noteValue = placed.isInNote
      ? placed.formula.parts.find(part => typeof part !== 'string')
      : undefined;
    if (noteValue !== undefined && typeof noteValue !== 'string') {
      const span = {from: placed.offset + noteValue.from, to: placed.offset + noteValue.to};
      return [computeProblem(cell.name, span, NOTE_VALUE_PROBLEM)];
    }
    const stands = placed.formula.parts.map(part => (typeof part === 'string' ? part : VALUE_STAND_IN));
    const problem = checkMath(stands.join(''), placed.formula.mode);
    if (problem === undefined) {
      return [];
    }
    const from = mapTexOffset(placed, stands, problem.offset);
    ERROR_TOKEN.lastIndex = from;
    const token = ERROR_TOKEN.exec(cell.source)?.[0] ?? '';
    const texTo = placed.offset + placed.formula.texTo;
    const to = Math.min(from + Math.max(token.length, 1), Math.max(texTo, from + 1));
    return [computeProblem(cell.name, {from, to}, `This formula will not draw: ${problem.message}`)];
  });
}

function computeProblem(
  cellName: string,
  span: {readonly from: number; readonly to: number},
  message: string
): SourceProblem {
  return {cell: cellName, span, severity: 'error', code: BROKEN_FORMULA_CODE, message};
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
