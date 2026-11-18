/*
 * A text cell's diagrams, checked by their own library as the author types, so a diagram that won't
 * draw is marked at the line it names. The check and its library load only once a text cell holds a
 * diagram fence, in edit mode, so a notebook with no diagram never loads them.
 */

import {useEffect, useRef, useState} from 'react';

import type {CellProblem} from '#/cellProblems.ts';
import type {CellRow} from '#/state/notebook.ts';
import {useEditorSelector} from '#/state/store.ts';
import type {NotebookMode} from '#/types/chrome.ts';

/*
 * Constants.
 */

/** Each cell's diagram problems, which hold only while the cell's source is the one checked. */
const NO_ANSWERS: ReadonlyMap<string, {readonly source: string; readonly problems: readonly CellProblem[]}> =
  new Map();

/** A fence that may open a diagram. The checker reads the cell's Markdown to be sure. */
const DIAGRAM_FENCE = /^ {0,3}`{3,}[ \t]*(?:mermaid|dot)(?:\s|$)/m;

/*
 * Helpers.
 */

/**
 * Each text cell's diagram problems, by cell name, for the source its compile check last read.
 * @sideEffect Loads the diagram checker and a diagram's library when a text cell holds a diagram.
 */
export function useDiagramProblems(
  rows: readonly CellRow[],
  mode: NotebookMode
): ReadonlyMap<string, {readonly source: string; readonly problems: readonly CellProblem[]}> {
  const cells = useEditorSelector(state => state.cells.entities);
  const [answers, setAnswers] = useState(NO_ANSWERS);
  const asked = useRef(new Map<string, string>());
  const textCells = rows.filter(row => row.cell.language === 'md').map(row => row.cell.name);
  const checkedSources = textCells.flatMap(cellName => {
    const source = cells[cellName]?.checked?.source;
    return source === undefined ? [] : [{cellName, source}];
  });

  useEffect(() => {
    if (mode !== 'edit') {
      return;
    }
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
            // A checker that couldn't load says nothing, and the cell's next edit asks again.
            asked.current.delete(cellName);
          }
        );
    }
  }, [mode, checkedSources]);

  return new Map(
    checkedSources.flatMap(({cellName, source}) => {
      const answer = answers.get(cellName);
      return answer?.source === source ? [[cellName, answer] as const] : [];
    })
  );
}
