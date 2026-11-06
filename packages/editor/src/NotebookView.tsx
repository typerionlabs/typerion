import type {CheckOutcome} from '@typerionlabs/compiler/browser';
import type {Notebook} from '@typerionlabs/format';
import {createRuntimeHost} from '@typerionlabs/runtime';
import type {FrameTheme, RuntimeHost} from '@typerionlabs/runtime';
import {useEffect, useEffectEvent, useRef, useState} from 'react';

import {computeCellProblems} from '#/cellProblems.ts';
import type {CellProblem} from '#/cellProblems.ts';
import {CellView} from '#/CellView.tsx';
import {useEditor} from '#/EditorProvider.tsx';
import {planRun} from '#/runPlan.ts';
import {applyRuntimeMessage, IDLE_RUN, NO_RUN} from '#/runStates.ts';
import type {CellRun} from '#/runStates.ts';
import {cellEdited, checkLanded, notebookOpened, runBlocked, runStarted, selectCell} from '#/state/cells.ts';
import {checkSettled, selectCheck} from '#/state/check.ts';
import {useEditorDispatch, useEditorSelector} from '#/state/store.ts';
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

const DARK_SCHEME = '(prefers-color-scheme: dark)';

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
  const frameRef = useRef<HTMLIFrameElement>(null);
  const runtimeRef = useRef<RuntimeHost | undefined>(undefined);
  const sourcesRef = useRef(readSources(notebook));
  const [run, setRun] = useState(NO_RUN);
  // The newest check, which a run waits for, the timer that starts the next, and a count of edits, with
  // the count at each cell's last, so an edit typed while a run waits stays marked as edited since.
  const checkingRef = useRef<{
    latest: Promise<CheckOutcome> | undefined;
    timer: number | undefined;
    editCount: number;
    lastEditByCell: Map<string, number>;
  }>({latest: undefined, timer: undefined, editCount: 0, lastEditByCell: new Map()});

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
      if (checkingRef.current.latest === pending) {
        dispatch(checkLanded(placeProblems(outcome, sources)));
        dispatch(checkSettled(summarizeCheck(outcome)));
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
    const stillEdited = [...checking.lastEditByCell].flatMap(([name, count]) =>
      count > startedAt ? [name] : []
    );
    dispatch(runStarted(stillEdited));
    runtime.run(plan.cells);
  };

  // The cells' chrome starts afresh with each notebook, before its first check lands.
  const openNotebook = useEffectEvent(() => {
    dispatch(notebookOpened(notebook.cells));
    void checkNow();
  });
  useEffect(() => openNotebook(), []);

  useEffect(() => {
    const frame = frameRef.current;
    if (frame === null) {
      throw new Error('A notebook rendered without its runtime frame.');
    }
    const scheme = window.matchMedia(DARK_SCHEME);
    // A sandbox origin the runtime refuses is the host's mistake, so it throws to the host's error page.
    const runtime = createRuntimeHost(
      frame,
      host.sandboxOrigin(notebookId),
      message => setRun(current => applyRuntimeMessage(current, message)),
      {theme: computeTheme(scheme)}
    );
    runtimeRef.current = runtime;
    const onSchemeChange = (): void => runtime.setTheme(computeTheme(scheme));
    scheme.addEventListener('change', onSchemeChange);
    return () => {
      scheme.removeEventListener('change', onSchemeChange);
      runtime.dispose();
      runtimeRef.current = undefined;
    };
  }, [host, notebookId]);

  useEffect(() => () => window.clearTimeout(checkingRef.current.timer), []);

  const line = computeCheckLine(check, run.uncaught);
  return (
    <div className={notebookColumn}>
      <p className={checkLine({tone: line.tone})} role="status">
        {line.text}
      </p>
      <ol className={cellList}>
        {notebook.cells.map(cell => (
          <li key={cell.name}>
            {cell.language === 'ts' ? (
              <NotebookCell
                cellName={cell.name}
                initialSource={cell.source}
                readSource={() => sourcesRef.current.get(cell.name) ?? cell.source}
                run={run.cells.get(cell.name) ?? IDLE_RUN}
                onSourceChange={source => handleSourceChange(cell.name, source)}
                onRun={() => void runNotebook(cell.name)}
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
  initialSource,
  readSource,
  run,
  onSourceChange,
  onRun
}: {
  cellName: string;
  initialSource: string;
  readSource: () => string;
  run: CellRun;
  onSourceChange: (source: string) => void;
  onRun: () => void;
}) {
  const cell = useEditorSelector(state => selectCell(state, cellName));
  return (
    <CellView
      cellName={cellName}
      initialSource={initialSource}
      readSource={readSource}
      problems={cell?.checked?.problems ?? NO_PROBLEMS}
      checkedSource={cell?.checked?.source}
      run={run}
      runBlock={cell?.runBlock}
      edits={cell?.isEditedSinceRun === true ? 'edited' : 'unedited'}
      onSourceChange={onSourceChange}
      onRun={onRun}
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
function computeCheckLine(check: ReturnType<typeof selectCheck>, uncaught: string | undefined): CheckLine {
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

function readSources(notebook: Notebook): Map<string, string> {
  return new Map(notebook.cells.map(cell => [cell.name, cell.source]));
}

/** The scheme the page paints in, which a cell's frames follow. */
function computeTheme(scheme: MediaQueryList): FrameTheme {
  return scheme.matches ? 'dark' : 'light';
}

/** Each cell's problems, placed once per check, so a render never places them again. */
function placeProblems(
  outcome: CheckOutcome,
  sources: ReadonlyMap<string, string>
): Parameters<typeof checkLanded>[0] {
  const problems = outcome.kind === 'checked' ? outcome.result.problems : [];
  return Object.fromEntries(
    [...sources].map(([cellName, source]) => [
      cellName,
      {problems: [...computeCellProblems(problems, cellName, source)], source}
    ])
  );
}

/** What the notebook's line says of a check, without its build, which stays out of the store. */
function summarizeCheck(outcome: CheckOutcome): Parameters<typeof checkSettled>[0] {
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
