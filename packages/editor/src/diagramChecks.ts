/*
 * A text cell's diagrams, checked by their own library as the author types, so a diagram that won't
 * draw is marked at the line it names, and a host holds a publish until every diagram has been checked.
 * The check and its library load only once a text cell holds a diagram fence, so a notebook with no
 * diagram never loads them.
 */

import {useEffect, useRef, useState} from 'react';

import type {CellProblem} from '#/cellProblems.ts';
import type {CellRow} from '#/state/notebook.ts';
import {useEditorSelector} from '#/state/store.ts';

/*
 * Types.
 */

/** Whether every diagram in the text as it stands has been checked, and the errors they hold. */
export type DiagramGate =
  | {readonly kind: 'checking'}
  | {readonly kind: 'checked'; readonly errorCount: number}
  | {readonly kind: 'crashed'; readonly message: string};

/** What a cell's diagram check said of one source: its problems, or why it couldn't check. */
export type DiagramAnswer =
  | {readonly source: string; readonly problems: readonly CellProblem[]}
  | {readonly source: string; readonly failure: string};

/*
 * Constants.
 */

const CHECKER_UNLOADED = 'The diagram checker couldn’t load. Reload the page to try again.';

/** Each cell's diagram problems, which hold only while the cell's source is the one checked. */
const NO_ANSWERS: ReadonlyMap<string, DiagramAnswer> = new Map();

/** A fence that may open a diagram. The checker reads the cell's Markdown to be sure. */
const DIAGRAM_FENCE = /^ {0,3}`{3,}[ \t]*(?:mermaid|dot)(?:\s|$)/m;

/*
 * Helpers.
 */

/**
 * Each text cell's diagram problems, by cell name, for the source its compile check last read, and
 * whether every diagram in the text as it stands has been checked.
 * @sideEffect Loads the diagram checker and a diagram's library when a text cell holds a diagram.
 */
export function useDiagramProblems(rows: readonly CellRow[]): {
  readonly problems: ReadonlyMap<
    string,
    {readonly source: string; readonly problems: readonly CellProblem[]}
  >;
  readonly gate: DiagramGate;
} {
  const cells = useEditorSelector(state => state.cells.entities);
  const [answers, setAnswers] = useState(NO_ANSWERS);
  const asked = useRef(new Map<string, string>());
  const textRows = rows.filter(row => row.cell.language === 'md');
  const checkedSources = textRows.flatMap(row => {
    const source = cells[row.cell.name]?.checked?.source;
    return source === undefined ? [] : [{cellName: row.cell.name, source}];
  });

  useEffect(() => {
    const due = checkedSources.filter(
      ({cellName, source}) => DIAGRAM_FENCE.test(source) && asked.current.get(cellName) !== source
    );
    for (const {cellName, source} of due) {
      asked.current.set(cellName, source);
      void import('#/diagramDiagnostics.ts')
        .then(({computeDiagramProblems}) => computeDiagramProblems(source))
        .then(
          problems => {
            setAnswers(kept => new Map(kept).set(cellName, {source, problems}));
          },
          () => {
            // The cell's next edit asks again. Until then a host can't count on its diagrams.
            asked.current.delete(cellName);
            setAnswers(kept => new Map(kept).set(cellName, {source, failure: CHECKER_UNLOADED}));
          }
        );
    }
  }, [checkedSources]);

  return {
    problems: new Map(
      checkedSources.flatMap(({cellName, source}) => {
        const answer = answers.get(cellName);
        return answer?.source === source && 'problems' in answer ? [[cellName, answer] as const] : [];
      })
    ),
    gate: computeDiagramGate(
      textRows.map(row => ({cellName: row.cell.name, source: row.cell.source})),
      answers
    )
  };
}

/**
 * Whether the diagrams in `sources`, the text as it stands, have each been checked, and how many errors
 * they hold. A cell's answer counts only for the source it was asked about.
 */
export function computeDiagramGate(
  sources: readonly {readonly cellName: string; readonly source: string}[],
  answers: ReadonlyMap<string, DiagramAnswer>
): DiagramGate {
  const due = sources.filter(({source}) => DIAGRAM_FENCE.test(source));
  const current = due.map(({cellName, source}) => {
    const answer = answers.get(cellName);
    return answer?.source === source ? answer : undefined;
  });
  const failed = current.find(answer => answer !== undefined && 'failure' in answer);
  if (failed !== undefined && 'failure' in failed) {
    return {kind: 'crashed', message: failed.failure};
  }
  if (current.some(answer => answer === undefined)) {
    return {kind: 'checking'};
  }
  const errorCount = current.reduce(
    (count, answer) =>
      count +
      (answer !== undefined && 'problems' in answer
        ? answer.problems.filter(problem => problem.severity === 'error').length
        : 0),
    0
  );
  return {kind: 'checked', errorCount};
}
