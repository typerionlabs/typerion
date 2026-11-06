import type {BuildResult} from '@typerionlabs/compiler';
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
import {css, cva} from '#styled-system/css/index.js';

/*
 * Types.
 */

type CheckLine = {readonly text: string; readonly tone: 'muted' | 'ok' | 'error'};

/** A check's answer, with each cell's problems placed in the source it checked. */
type CheckState = {
  readonly outcome: CheckOutcome | undefined;
  readonly cells: ReadonlyMap<string, {readonly problems: readonly CellProblem[]; readonly source: string}>;
};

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
  const frameRef = useRef<HTMLIFrameElement>(null);
  const runtimeRef = useRef<RuntimeHost | undefined>(undefined);
  const sourcesRef = useRef(readSources(notebook));
  const [check, setCheck] = useState<CheckState>({outcome: undefined, cells: new Map()});
  const [run, setRun] = useState(NO_RUN);
  const [editedSinceRun, setEditedSinceRun] = useState<ReadonlySet<string>>(new Set());
  // Why the last press of Run did nothing, said in the cell it was pressed in.
  const [runBlock, setRunBlock] = useState<{cellName: string; reason: string} | undefined>(undefined);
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
        setCheck({outcome, cells: placeProblems(outcome, sources)});
      }
    });
    return pending;
  };

  const handleSourceChange = (cellName: string, source: string): void => {
    const checking = checkingRef.current;
    sourcesRef.current.set(cellName, source);
    checking.editCount += 1;
    checking.lastEditByCell.set(cellName, checking.editCount);
    setEditedSinceRun(current => (current.has(cellName) ? current : new Set(current).add(cellName)));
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
      setRunBlock({cellName, reason: plan.reason});
      return;
    }
    const runtime = runtimeRef.current;
    if (runtime === undefined) {
      setRunBlock({cellName, reason: 'The notebook’s runtime has stopped. Reload the page to start it.'});
      return;
    }
    setRunBlock(undefined);
    setEditedSinceRun(
      current => new Set([...current].filter(name => (checking.lastEditByCell.get(name) ?? 0) > startedAt))
    );
    runtime.run(plan.cells);
  };

  // Checked once on open. Edits schedule their own checks.
  const checkOnOpen = useEffectEvent(() => void checkNow());
  useEffect(() => checkOnOpen(), []);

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

  const line = computeCheckLine(check.outcome, run.uncaught);
  return (
    <div className={notebookColumn}>
      <p className={checkLine({tone: line.tone})} role="status">
        {line.text}
      </p>
      <ol className={cellList}>
        {notebook.cells.map(cell => (
          <li key={cell.name}>
            {cell.language === 'ts' ? (
              <CellView
                cellName={cell.name}
                initialSource={cell.source}
                readSource={() => sourcesRef.current.get(cell.name) ?? cell.source}
                problems={check.cells.get(cell.name)?.problems ?? NO_PROBLEMS}
                checkedSource={check.cells.get(cell.name)?.source}
                run={run.cells.get(cell.name) ?? IDLE_RUN}
                runBlock={runBlock?.cellName === cell.name ? runBlock.reason : undefined}
                edits={editedSinceRun.has(cell.name) ? 'edited' : 'unedited'}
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
function computeCheckLine(outcome: CheckOutcome | undefined, uncaught: string | undefined): CheckLine {
  if (uncaught !== undefined) {
    return {text: uncaught, tone: 'error'};
  }
  if (outcome === undefined) {
    return {text: 'Type-checking…', tone: 'muted'};
  }
  if (outcome.kind === 'crashed') {
    return {text: outcome.message, tone: 'error'};
  }
  return computeResultLine(outcome.result);
}

function readSources(notebook: Notebook): Map<string, string> {
  return new Map(notebook.cells.map(cell => [cell.name, cell.source]));
}

/** The scheme the page paints in, which a cell's frames follow. */
function computeTheme(scheme: MediaQueryList): FrameTheme {
  return scheme.matches ? 'dark' : 'light';
}

/** Each cell's problems, placed once per check, so a render never places them again. */
function placeProblems(outcome: CheckOutcome, sources: ReadonlyMap<string, string>): CheckState['cells'] {
  const problems = outcome.kind === 'checked' ? outcome.result.problems : [];
  return new Map(
    [...sources].map(([cellName, source]) => [
      cellName,
      {problems: computeCellProblems(problems, cellName, source), source}
    ])
  );
}

function computeResultLine(result: BuildResult): CheckLine {
  const notebookProblem = result.problems.find(problem => problem.kind === 'notebook');
  if (notebookProblem !== undefined) {
    return {text: notebookProblem.message, tone: 'error'};
  }
  const errorCount = result.problems.filter(problem => problem.severity === 'error').length;
  if (errorCount > 0) {
    return {text: errorCount === 1 ? '1 type error' : `${errorCount} type errors`, tone: 'error'};
  }
  return {text: 'No type errors', tone: 'ok'};
}
