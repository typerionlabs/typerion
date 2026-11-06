import type {CheckOutcome} from '@typerionlabs/compiler/browser';
import type {Notebook} from '@typerionlabs/format';
import type {ControlValue, DisplayValue, FigureValue, TablePage, TableQuery} from '@typerionlabs/runtime';
import {useEffect, useEffectEvent, useRef, useState} from 'react';
import type {ReactNode} from 'react';

import type {CellEditorLanguage} from '#/cellEditorView.ts';
import {computeCellProblems} from '#/cellProblems.ts';
import type {CellProblem} from '#/cellProblems.ts';
import {CellView} from '#/CellView.tsx';
import {DataTable} from '#/DataTable.tsx';
import type {PickOutcome} from '#/DataTable.tsx';
import {DisplayFrame} from '#/DisplayFrame.tsx';
import {useEditor} from '#/EditorProvider.tsx';
import {listCellsEditedSince, planRun} from '#/runPlan.ts';
import {askToStop, pickTableRows, readNextPickRevision, sendControlValue} from '#/runStates.ts';
import type {CellRun} from '#/runStates.ts';
import {useCellRun, useRunValue} from '#/runStore.ts';
import type {RunStore} from '#/runStore.ts';
import {
  cellEdited,
  checkLanded,
  notebookClosed,
  notebookOpened,
  runBlocked,
  runStarted,
  selectCell
} from '#/state/cells.ts';
import type {CheckedCell, CheckSummary} from '#/state/cells.ts';
import {selectCheck} from '#/state/check.ts';
import type {CheckState} from '#/state/check.ts';
import {useEditorDispatch, useEditorSelector} from '#/state/store.ts';
import {useNotebookRuntime} from '#/useNotebookRuntime.ts';
import {ViewFrame} from '#/ViewFrame.tsx';
import {css, cva} from '#styled-system/css/index.js';

/*
 * Types.
 */

type CheckLine = {readonly text: string; readonly tone: 'muted' | 'ok' | 'error'};

/*
 * Constants.
 */

/** A pause in typing this long checks the notebook, so a burst of keys costs one check. */
const CHECK_DELAY_MS = 250;

const NO_PROBLEMS: readonly CellProblem[] = [];

/*
 * Components.
 */

/**
 * A notebook's cells, checked as they're edited and run in the notebook's own sandbox. Runtime values
 * stay in the runtime: the view keeps only what it reports.
 */
export function NotebookView({
  notebookId,
  notebook,
  onEdit
}: {
  readonly notebookId: string;
  /** The notebook as opened. The editors own each cell's text from then on. */
  readonly notebook: Notebook;
  /** An edit. `readNotebook` reads the whole notebook, which waits until it's needed. */
  readonly onEdit: (readNotebook: () => Notebook) => void;
}) {
  const {host, checker} = useEditor();
  const dispatch = useEditorDispatch();
  const check = useEditorSelector(selectCheck);
  const sourcesRef = useRef(readSources(notebook));
  const {runs, runtimeRef, frameRef, listRef} = useNotebookRuntime(host.sandboxOrigin(notebookId));
  const uncaught = useRunValue(runs, run => run.uncaught);
  // The newest check, which a run waits for, the timer that starts the next, and a count of edits, with
  // the count at each cell's last, so an edit typed while a run waits stays marked as edited since.
  // `isOpen` turns false as the view closes, so a check or a run that settles later says nothing into the
  // store, which outlives the view and may hold the next notebook by then.
  const checkingRef = useRef<{
    latest: Promise<CheckOutcome> | undefined;
    timer: number | undefined;
    editCount: number;
    lastEditByCell: Map<string, number>;
    isOpen: boolean;
  }>({latest: undefined, timer: undefined, editCount: 0, lastEditByCell: new Map(), isOpen: true});

  const readNotebook = (): Notebook => ({
    ...notebook,
    cells: notebook.cells.map(cell => ({...cell, source: sourcesRef.current.get(cell.name) ?? cell.source}))
  });

  const checkNow = (): Promise<CheckOutcome> => {
    window.clearTimeout(checkingRef.current.timer);
    checkingRef.current.timer = undefined;
    const sources = new Map(sourcesRef.current);
    const pending = checker.check(readNotebook());
    checkingRef.current.latest = pending;
    void pending.then(outcome => {
      if (checkingRef.current.isOpen && checkingRef.current.latest === pending) {
        dispatch(checkLanded({cells: placeProblems(outcome, sources), summary: summarizeCheck(outcome)}));
      }
    });
    return pending;
  };

  const handleSourceChange = (cellName: string, source: string): void => {
    const checking = checkingRef.current;
    sourcesRef.current.set(cellName, source);
    checking.editCount += 1;
    checking.lastEditByCell.set(cellName, checking.editCount);
    dispatch(cellEdited(cellName));
    window.clearTimeout(checking.timer);
    checking.timer = window.setTimeout(() => void checkNow(), CHECK_DELAY_MS);
    onEdit(readNotebook);
  };

  const runNotebook = async (cellName: string): Promise<void> => {
    const checking = checkingRef.current;
    const startedAt = checking.editCount;
    const isCheckWaiting = checking.timer !== undefined || checking.latest === undefined;
    const outcome = await (isCheckWaiting ? checkNow() : checking.latest!);
    if (!checking.isOpen) {
      return;
    }
    const plan = planRun(outcome, readNotebook());
    if (plan.kind === 'blocked') {
      dispatch(runBlocked({cellName, reason: plan.reason}));
      return;
    }
    const runtime = runtimeRef.current;
    if (runtime === undefined) {
      dispatch(
        runBlocked({cellName, reason: 'The notebook’s runtime has stopped. Reload the page to start it.'})
      );
      return;
    }
    dispatch(runStarted(listCellsEditedSince(checking.lastEditByCell, startedAt)));
    runtime.run(plan.cells);
  };

  // The cells' chrome starts afresh with each notebook, before its first check lands.
  const openNotebook = useEffectEvent(() => {
    dispatch(notebookOpened(notebook.cells.map(cell => cell.name)));
    void checkNow();
  });
  useEffect(() => {
    const checking = checkingRef.current;
    // Open again on each setup, since React may close and reopen an effect, as its strict mode does.
    checking.isOpen = true;
    openNotebook();
    return () => {
      checking.isOpen = false;
      checking.latest = undefined;
      window.clearTimeout(checking.timer);
      dispatch(notebookClosed());
    };
  }, [dispatch]);

  const changeControl = (cellName: string, controlId: number, value: ControlValue): void => {
    runs.update(current => sendControlValue(current, cellName, controlId, value));
    runtimeRef.current?.setControl(cellName, controlId, value);
  };
  // One function for the notebook's life, so a table asks again only as what it asks changes.
  const [queryTable] = useState(
    () =>
      (cellName: string, query: TableQuery): Promise<TablePage | undefined> =>
        runtimeRef.current?.queryTable(cellName, query) ?? Promise.resolve(undefined)
  );
  // The runtime hears the picks first, so picks it refuses never show as made.
  const pickRows = (cellName: string, rowIds: readonly string[]): PickOutcome => {
    const revision = readNextPickRevision(runs.read(), cellName);
    try {
      runtimeRef.current?.setTableSelection(cellName, rowIds, revision);
    } catch {
      return 'refused';
    }
    runs.update(current => pickTableRows(current, cellName, rowIds, revision));
    return 'sent';
  };

  const line = computeCheckLine(check, uncaught);
  return (
    <div className={notebookColumn}>
      <p className={checkLine({tone: line.tone})} role="status">
        {line.text}
      </p>
      <ol className={cellList} ref={listRef}>
        {notebook.cells.map(cell => (
          <li key={cell.name} data-cell={cell.name}>
            {cell.language === 'ts' || cell.language === 'py' ? (
              <NotebookCell
                cellName={cell.name}
                language={cell.language}
                initialSource={cell.source}
                readSource={() => sourcesRef.current.get(cell.name) ?? cell.source}
                runs={runs}
                sandboxOrigin={host.sandboxOrigin(notebookId)}
                shape={cell.shell === undefined ? 'plain' : 'view'}
                onSourceChange={source => handleSourceChange(cell.name, source)}
                onRun={() => void runNotebook(cell.name)}
                onStop={() => {
                  runs.update(current => askToStop(current, cell.name));
                  runtimeRef.current?.stopCell(cell.name);
                }}
                onControlChange={(controlId, value) => changeControl(cell.name, controlId, value)}
                onQueryTable={queryTable}
                onPickRows={rowIds => pickRows(cell.name, rowIds)}
              />
            ) : (
              <p className={unsupportedCell}>
                Cell <code>{cell.name}</code> is {cell.language}, which this editor doesn’t show yet.
              </p>
            )}
          </li>
        ))}
      </ol>
      <iframe ref={frameRef} title="Notebook runtime" hidden />
    </div>
  );
}

/**
 * A cell with its chrome from the store. Before the store knows the cell, as in a server render, it
 * draws as unchecked and unrun.
 */
function NotebookCell({
  cellName,
  language,
  initialSource,
  readSource,
  runs,
  sandboxOrigin,
  shape,
  onSourceChange,
  onRun,
  onStop,
  onControlChange,
  onQueryTable,
  onPickRows
}: {
  cellName: string;
  language: CellEditorLanguage;
  initialSource: string;
  readSource: () => string;
  runs: RunStore;
  /** The sandbox the cell's view and figure frames load from. */
  sandboxOrigin: string;
  /** A view cell draws in a frame of its own, where a plain cell's output shows. */
  shape: 'plain' | 'view';
  onSourceChange: (source: string) => void;
  onRun: () => void;
  onStop: () => void;
  onControlChange: (controlId: number, value: ControlValue) => void;
  onQueryTable: (cellName: string, query: TableQuery) => Promise<TablePage | undefined>;
  onPickRows: (rowIds: readonly string[]) => PickOutcome;
}) {
  const cell = useEditorSelector(state => selectCell(state, cellName));
  const run = useCellRun(runs, cellName);
  const figure = readFigure(run.display);
  return (
    <CellView
      cellName={cellName}
      language={language}
      initialSource={initialSource}
      readSource={readSource}
      problems={cell?.checked?.problems ?? NO_PROBLEMS}
      checkedSource={cell?.checked?.source}
      run={run}
      runBlock={cell?.runBlock}
      edits={cell?.isEditedSinceRun === true ? 'edited' : 'unedited'}
      onSourceChange={onSourceChange}
      onRun={onRun}
      onStop={onStop}
      onControlChange={onControlChange}
      view={
        shape === 'view' ? (
          <ViewFrame cellName={cellName} sandboxOrigin={sandboxOrigin} legend={run.legend} />
        ) : undefined
      }
      figure={computeFigure(cellName, run, sandboxOrigin, figure, {onQueryTable, onPickRows})}
    />
  );
}

/*
 * Styles.
 */

/** The column a cell lays itself out by: its width, not the window's, since a sidebar takes some. */
const notebookColumn = css({
  containerName: 'article',
  containerType: 'inline-size',
  display: 'flex',
  flexDirection: 'column',
  gap: 'notebook'
});

const checkLine = cva({
  base: {
    paddingInline: 'cell.inline',
    fontSize: 'note',
    color: 'text.muted',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis'
  },
  variants: {tone: {muted: {color: 'text.muted'}, ok: {color: 'success'}, error: {color: 'danger'}}}
});

const cellList = css({display: 'flex', flexDirection: 'column', gap: 'notebook.cells'});

const unsupportedCell = css({paddingInline: 'cell.inline', fontSize: 'note', color: 'text.muted'});

/*
 * Helpers.
 */

/** The notebook's one line about itself: an error thrown outside any cell, then the check's answer. */
function computeCheckLine(check: CheckState, uncaught: string | undefined): CheckLine {
  if (uncaught !== undefined) {
    return {text: uncaught, tone: 'error'};
  }
  if (check.kind === 'checking') {
    return {text: 'Type-checking…', tone: 'muted'};
  }
  if (check.kind === 'crashed') {
    return {text: check.message, tone: 'error'};
  }
  if (check.notebookProblem !== undefined) {
    return {text: check.notebookProblem, tone: 'error'};
  }
  if (check.errorCount > 0) {
    return {text: check.errorCount === 1 ? '1 type error' : `${check.errorCount} type errors`, tone: 'error'};
  }
  return {text: 'No type errors', tone: 'ok'};
}

/** What shows a cell's display: a frame for a figure, or its table as page content. */
function computeFigure(
  cellName: string,
  run: CellRun,
  sandboxOrigin: string,
  figure: FigureValue | undefined,
  tables: {
    readonly onQueryTable: (cellName: string, query: TableQuery) => Promise<TablePage | undefined>;
    readonly onPickRows: (rowIds: readonly string[]) => PickOutcome;
  }
): ReactNode {
  if (run.display?.kind === 'table') {
    return (
      <DataTable
        cellName={cellName}
        table={run.display}
        picks={run.picks}
        onQuery={tables.onQueryTable}
        onPick={tables.onPickRows}
      />
    );
  }
  return figure === undefined ? undefined : (
    <DisplayFrame cellName={cellName} sandboxOrigin={sandboxOrigin} display={figure} />
  );
}

/** The figure a display frame draws, or `undefined` for none, or for a table, which no frame draws. */
function readFigure(display: DisplayValue | undefined): FigureValue | undefined {
  return display === undefined || display.kind === 'table' ? undefined : display;
}

function readSources(notebook: Notebook): Map<string, string> {
  return new Map(notebook.cells.map(cell => [cell.name, cell.source]));
}

/** Each cell's problems, placed once per check, so a render never places them again. */
function placeProblems(
  outcome: CheckOutcome,
  sources: ReadonlyMap<string, string>
): Record<string, CheckedCell> {
  const problems = outcome.kind === 'checked' ? outcome.result.problems : [];
  return Object.fromEntries(
    [...sources].map(([cellName, source]) => [
      cellName,
      {problems: [...computeCellProblems(problems, cellName, source)], source}
    ])
  );
}

/** What the notebook's line says of a check, without its build, which stays out of the store. */
function summarizeCheck(outcome: CheckOutcome): CheckSummary {
  if (outcome.kind === 'crashed') {
    return {kind: 'crashed', message: outcome.message};
  }
  const {problems} = outcome.result;
  return {
    kind: 'checked',
    errorCount: problems.filter(problem => problem.severity === 'error').length,
    notebookProblem: problems.find(problem => problem.kind === 'notebook')?.message
  };
}
