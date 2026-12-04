/*
 * A text cell's diagrams, checked by their own library as the author types, so a diagram that won't
 * draw is marked at the line it names, and a host holds a publish until every diagram has been checked.
 * The check and its library load only once a text cell holds a diagram fence, so a notebook with no
 * diagram never loads them.
 */

import {isTextCell} from '@typerionlabs/format/languages';
import {useEffect, useState} from 'react';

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

/** Why a host can't count on a notebook's diagrams yet, when the check couldn't run twice running. */
const CHECK_UNAVAILABLE =
  'The diagram check couldn’t run. Edit the notebook or reload the page to try again.';

/** Each cell's diagram problems, which hold only while the cell's source is the one checked. */
const NO_ANSWERS: ReadonlyMap<string, DiagramAnswer> = new Map();

/** A fence that may open a diagram. The checker reads the cell's Markdown to be sure. */
const DIAGRAM_FENCE = /^ {0,3}`{3,}[ \t]*(?:mermaid|dot)(?:\s|$)/m;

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
  const [asker] = useState(() =>
    createDiagramAsker(checkSource, (cellName, answer) =>
      setAnswers(kept => new Map(kept).set(cellName, answer))
    )
  );
  const textRows = rows.filter(row => isTextCell(row.cell));
  const checkedSources = textRows.flatMap(row => {
    const source = cells[row.cell.name]?.checked?.source;
    return source === undefined ? [] : [{cellName: row.cell.name, source}];
  });
  // A value, not the array, so the effect runs again only when a checked source changes.
  const checkedKey = JSON.stringify(checkedSources);

  useEffect(() => {
    const sources = JSON.parse(checkedKey) as typeof checkedSources;
    for (const {cellName, source} of sources) {
      if (DIAGRAM_FENCE.test(source)) {
        asker.ask(cellName, source);
      }
    }
  }, [asker, checkedKey]);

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

/*
 * Helpers.
 */

/**
 * Asks `check` about each cell's source once, and hands on only the answer about the source last asked,
 * so a slow answer about older text never replaces a newer one. A check that couldn't run twice answers
 * with a failure, and the cell's next source asks again.
 */
export function createDiagramAsker(
  check: (source: string) => Promise<readonly CellProblem[]>,
  onAnswer: (cellName: string, answer: DiagramAnswer) => void
): {readonly ask: (cellName: string, source: string) => void} {
  const asked = new Map<string, string>();
  return {
    ask: (cellName, source) => {
      if (asked.get(cellName) === source) {
        return;
      }
      asked.set(cellName, source);
      const readIsCurrent = () => asked.get(cellName) === source;
      // A check that couldn't run, such as a worker that didn't start, says nothing of the diagrams, so
      // it's asked once more before the cell is answered with a failure.
      void check(source)
        .catch(() => check(source))
        .then(
          problems => {
            if (readIsCurrent()) {
              onAnswer(cellName, {source, problems});
            }
          },
          () => {
            if (readIsCurrent()) {
              asked.delete(cellName);
              onAnswer(cellName, {source, failure: CHECK_UNAVAILABLE});
            }
          }
        );
    }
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

/**
 * A cell's diagram problems.
 * @sideEffect Loads the diagram checker and a diagram's library.
 */
async function checkSource(source: string): Promise<readonly CellProblem[]> {
  const {computeDiagramProblems} = await import('#/diagramDiagnostics.ts');
  return computeDiagramProblems(source);
}
