/*
 * The problems with a text cell's diagrams, in the words the drawing shows: an error at the line its
 * library can't read, or at a live value placed where it can't fill the diagram as text.
 */

import {splitTextCell} from '@typerionlabs/format/cells';
import type {TextPlaceholder, TextSegment} from '@typerionlabs/format/cells';
import {findDiagramValueProblem, unescapeDiagramText} from '@typerionlabs/format/text-preparation';

import type {CellProblem} from '#/cellProblems.ts';
import {checkDiagram} from '#/diagramRendering.ts';
import type {DiagramProblem} from '#/textTemplate.ts';

/*
 * Types.
 */

type TextDiagram = Extract<TextSegment, {readonly diagram: unknown}>['diagram'];

/*
 * Constants.
 */

/** What a live value is checked as: a plain word, which any label holds. */
const VALUE_STAND_IN = 'value';

/*
 * Helpers.
 */

/**
 * Each diagram's problem in a text cell's `source`, in source order. A diagram whose live values can't
 * fill it is never drawn, so its library isn't asked. `check` asks the library, the page's own by default.
 * @sideEffect Loads a diagram's library when the cell holds a diagram its values can fill.
 */
export async function computeDiagramProblems(
  source: string,
  check: typeof checkDiagram = checkDiagram
): Promise<readonly CellProblem[]> {
  const diagrams = splitTextCell(source).flatMap(segment => ('diagram' in segment ? [segment.diagram] : []));
  const problems = await Promise.all(diagrams.map(diagram => checkTextDiagram(source, diagram, check)));
  return problems.flatMap(problem => (problem === undefined ? [] : [problem]));
}

async function checkTextDiagram(
  source: string,
  diagram: TextDiagram,
  check: typeof checkDiagram
): Promise<CellProblem | undefined> {
  const valueProblem = findDiagramValueProblem(diagram.language, diagram.parts);
  if (valueProblem !== undefined) {
    const value = findMarkedValue(diagram.parts, valueProblem.partIndex);
    return placeProblem(source, value?.from ?? diagram.bodyFrom, value?.to, valueProblem.message);
  }
  const filled = diagram.parts
    .map(part => (typeof part === 'string' ? unescapeDiagramText(part) : VALUE_STAND_IN))
    .join('');
  const problem = await check(diagram.language, filled);
  if (problem === undefined) {
    return undefined;
  }
  return placeAtLine(source, diagram, problem);
}

/** The live value the scan stopped at, else the first one after it, else the diagram's first. */
function findMarkedValue(
  parts: readonly (string | TextPlaceholder)[],
  partIndex: number
): TextPlaceholder | undefined {
  const values = parts.flatMap((part, index) => (typeof part === 'string' ? [] : [{part, index}]));
  return (values.find(value => value.index >= partIndex) ?? values[0])?.part;
}

/** An error across the diagram line the problem names, or its first line when it names none. */
function placeAtLine(source: string, diagram: TextDiagram, problem: DiagramProblem): CellProblem {
  const bodyTo = diagram.parts.reduce<number>(
    (end, part) => end + (typeof part === 'string' ? part.length : part.to - part.from),
    diagram.bodyFrom
  );
  const lines = source.slice(diagram.bodyFrom, bodyTo).replace(/\n$/, '').split('\n');
  const lineIndex = Math.min(Math.max((problem.line ?? 1) - 1, 0), lines.length - 1);
  const from = lines.slice(0, lineIndex).reduce((offset, line) => offset + line.length + 1, diagram.bodyFrom);
  return placeProblem(source, from, from + (lines[lineIndex] ?? '').length, problem.problem);
}

/** An error from `from` to `to`, at least one character wide so the editor can underline it. */
function placeProblem(source: string, from: number, to: number | undefined, message: string): CellProblem {
  const before = source.slice(0, from);
  return {
    from,
    to: Math.min(Math.max(to ?? from, from + 1), source.length),
    line: before.split('\n').length,
    column: from - before.lastIndexOf('\n'),
    severity: 'error',
    message,
    code: undefined,
    isTypeError: false
  };
}
