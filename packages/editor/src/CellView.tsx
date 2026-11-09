import type {CellLanguage} from '@typerionlabs/format';
import type {ControlValue} from '@typerionlabs/runtime';
import {Button, useIsHydrated} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useId, useRef, useState} from 'react';
import type {ComponentProps, ReactNode} from 'react';

import {CellControls} from '#/CellControls.tsx';
import {CellEditor} from '#/CellEditor.tsx';
import type {CellEditorLinks} from '#/CellEditor.tsx';
import type {CellEditorView} from '#/cellEditorView.ts';
import {CellHeading} from '#/CellHeading.tsx';
import type {CellAuthoring} from '#/CellHeading.tsx';
import {CellMenu} from '#/CellMenu.tsx';
import type {CellProblem} from '#/cellProblems.ts';
import {computeCellStatus} from '#/cellStatus.ts';
import type {CellStatus} from '#/cellStatus.ts';
import {OutputBoundary} from '#/OutputBoundary.tsx';
import type {CellRun} from '#/runStates.ts';
import {createStatusSettler} from '#/statusSettler.ts';
import type {StatusPhase} from '#/statusSettler.ts';
import {TextProse} from '#/TextProse.tsx';
import type {PreparedTextTemplate, TextMarks} from '#/textTemplate.ts';
import {css, cva} from '#styled-system/css/index.js';

/*
 * Constants.
 */

/**
 * A Python cell that runs this long offers to stop, since its loop may never end. A TypeScript loop
 * stops itself once it runs too long without a pause.
 */
const STILL_RUNNING_MS = 10_000;

const STILL_RUNNING_STATUS: CellStatus = {text: 'Still running', shortText: 'Running…', tone: 'busy'};

/** How to run a cell, which every empty output says the same way. */
const RUN_HINT = 'Run this cell with Run or ⌘/Ctrl+Enter.';

/** From this width of the notebook's column, a cell sets its output beside its code. */
const SPLIT_COLUMN = '@article/split';

/*
 * Components.
 */

/** One notebook cell, with prose for text and an editor beside output for code. */
export function CellView(props: {
  readonly cellName: string;
  readonly language: CellLanguage;
  /** Current controlled Markdown source, or the opening source for a code cell. */
  readonly initialSource: string;
  readonly readSource: () => string;
  readonly problems: readonly CellProblem[];
  /** The source `problems` were found in, or `undefined` before the first check. */
  readonly checkedSource: string | undefined;
  readonly run: CellRun;
  /** Why the last press of Run in this cell did nothing. */
  readonly runBlock: string | undefined;
  readonly edits: 'edited' | 'unedited';
  /** A view cell's frame, which draws where its output shows, with its controls under it. */
  readonly view: ReactNode | undefined;
  /** The frame the cell's figure draws in, which its exports' list doesn't repeat as text. */
  readonly figure: ReactNode | undefined;
  /** The editor's ways to the notebook, whose `onRun` the header's Run takes too. */
  readonly links: CellEditorLinks;
  readonly authoring: CellAuthoring;
  readonly marks?: TextMarks;
  readonly anchorPrefix?: string;
  readonly onTemplateChange?: (template: PreparedTextTemplate | undefined) => void;
  /** Stops the cell's run under way. */
  readonly onStop: () => void;
  readonly onControlChange: (controlId: number, value: ControlValue) => void;
}) {
  if (props.language === 'md') {
    return <TextCellView {...props} />;
  }
  const {
    cellName,
    language,
    initialSource,
    readSource,
    problems,
    checkedSource,
    run,
    runBlock,
    edits,
    view,
    figure,
    links,
    authoring,
    onStop,
    onControlChange
  } = props;
  const controls =
    run.controls.length === 0 ? undefined : (
      <CellControls cellName={cellName} controls={run.controls} onChange={onControlChange} />
    );
  return (
    <article className={cell} aria-label={`Cell ${cellName}`}>
      <CellHeader
        cellName={cellName}
        language={language}
        status={computeCellStatus(problems, run, edits)}
        runStatus={run.status}
        authoring={authoring}
        onRun={links.onRun}
        onStop={onStop}
      />
      <div className={cellBody}>
        <div className={cellSource}>
          <CellEditor
            cellName={cellName}
            language={language}
            initialSource={initialSource}
            readSource={readSource}
            problems={problems}
            checkedSource={checkedSource}
            links={links}
          />
          <ProblemList problems={problems} />
        </div>
        <section className={output} aria-label={`Output of cell ${cellName}`}>
          <span className={outputLabel}>Output</span>
          {runBlock !== undefined && (
            <p className={outputNotice} role="alert">
              {runBlock}
            </p>
          )}
          <OutputBoundary cellName={cellName} drawnFrom={[run.controls, run.display, run.error]}>
            {view === undefined && controls}
            {view}
            {view !== undefined && controls}
            <CellOutput run={run} figure={figure} />
          </OutputBoundary>
        </section>
      </div>
    </article>
  );
}

type CellViewProps = ComponentProps<typeof CellView>;

function TextCellView(props: CellViewProps) {
  const {
    cellName,
    initialSource,
    readSource,
    problems,
    checkedSource,
    run,
    edits,
    links,
    authoring,
    onStop,
    onControlChange
  } = props;
  const [mode, setMode] = useState<'article' | 'editing'>(() =>
    initialSource.trim() === '' ? 'editing' : 'article'
  );
  const actionId = useId();
  const focusOnLoad = useRef(false);
  const isHydrated = useIsHydrated();
  const startEditing = (): void => {
    focusOnLoad.current = links.onFocusRequested === undefined;
    links.onFocusRequested?.();
    setMode('editing');
  };
  const revealEditor = useEffectEvent(() => {
    focusOnLoad.current = false;
    setMode('editing');
  });
  const {subscribeToReveals} = links;
  useEffect(() => subscribeToReveals?.(revealEditor), [subscribeToReveals]);
  const finishEditing = (): void => {
    focusOnLoad.current = false;
    setMode('article');
    document.getElementById(actionId)?.focus();
    if (run.status === 'idle') {
      links.onRun();
    }
  };
  const handleViewChange = (editor: CellEditorView | undefined): void => {
    links.onViewChange(editor);
    if (editor !== undefined && focusOnLoad.current) {
      focusOnLoad.current = false;
      editor.focus();
    }
  };
  const controls =
    run.controls.length === 0 ? undefined : (
      <CellControls cellName={cellName} controls={run.controls} onChange={onControlChange} />
    );
  const prose = renderTextProse(props, mode);
  const runOutput = renderTextRunOutput(props, controls);
  return (
    <article className={cell} aria-label={`Cell ${cellName}`}>
      <CellHeader
        cellName={cellName}
        language="md"
        status={computeCellStatus(problems, run, edits)}
        runStatus={run.status}
        authoring={authoring}
        onRun={links.onRun}
        onStop={onStop}
        textAction={
          <Button
            id={actionId}
            size="sm"
            isDisabled={!isHydrated}
            onPress={mode === 'editing' ? finishEditing : startEditing}
            aria-label={`${mode === 'editing' ? 'Finish editing' : 'Edit'} text of cell ${cellName}`}
          >
            {mode === 'editing' ? 'Done' : 'Edit'}
          </Button>
        }
      />
      {mode === 'editing' ? (
        <div className={cellBody}>
          <div className={cellSource}>
            <CellEditor
              cellName={cellName}
              language="md"
              initialSource={initialSource}
              readSource={readSource}
              problems={problems}
              checkedSource={checkedSource}
              links={{...links, onRun: finishEditing, onViewChange: handleViewChange}}
            />
            <ProblemList problems={problems} />
          </div>
          <section className={output} aria-label={`Output of cell ${cellName}`}>
            <span className={outputLabel}>Output</span>
            {prose}
            {runOutput}
          </section>
        </div>
      ) : (
        <div className={textBody}>
          {/* The header's Edit is the accessible control. A prose tap is only a pointer convenience. */}
          <div
            onClick={event => {
              if (!(event.target instanceof Element) || event.target.closest('a') === null) {
                startEditing();
              }
            }}
          >
            {prose}
          </div>
          <ProblemList problems={problems} />
          {runOutput}
        </div>
      )}
    </article>
  );
}

function renderTextProse(
  {initialSource, run, marks, anchorPrefix, onTemplateChange}: CellViewProps,
  mode: 'article' | 'editing'
) {
  return (
    <>
      {mode === 'article' && initialSource.trim() === '' && (
        <p>
          Tap to write. Markdown, with live values as {'${'}expression{'}'}.
        </p>
      )}
      <TextProse
        source={initialSource}
        output={run.text}
        marks={marks}
        anchorPrefix={anchorPrefix}
        mode={mode}
        onTemplateChange={onTemplateChange}
      />
    </>
  );
}

function renderTextRunOutput({cellName, run, runBlock, view, figure}: CellViewProps, controls: ReactNode) {
  return (
    <>
      {runBlock !== undefined && (
        <p className={outputNotice} role="alert">
          {runBlock}
        </p>
      )}
      <OutputBoundary cellName={cellName} drawnFrom={[run.controls, run.display, run.error]}>
        {view === undefined && controls}
        {view}
        {view !== undefined && controls}
        {figure}
        {run.status === 'skipped' && (
          <p className={outputNotice}>
            Skipped because cell <code>{run.blockedBy}</code> did not finish.
          </p>
        )}
        {run.error !== undefined && run.stop !== 'stopped' && <pre className={outputError}>{run.error}</pre>}
        {run.logs.length > 0 && <ConsoleLog run={run} />}
      </OutputBoundary>
    </>
  );
}

/** The cell's language, name, status and actions, with Stop once a Python run goes on and on. */
function CellHeader({
  cellName,
  language,
  status,
  runStatus,
  authoring,
  onRun,
  onStop,
  textAction
}: {
  cellName: string;
  language: CellLanguage;
  status: CellStatus;
  runStatus: CellRun['status'];
  authoring: CellAuthoring;
  onRun: () => void;
  onStop: () => void;
  textAction?: ReactNode;
}) {
  const isStoppable = useIsLongRunning(runStatus) && language === 'py';
  // Run is a React handler, so it waits for hydration rather than doing nothing before it.
  const isHydrated = useIsHydrated();
  return (
    <header className={cellHeader}>
      <CellHeading cellName={cellName} language={language} authoring={authoring} />
      <StatusText status={useSettledStatus(isStoppable ? STILL_RUNNING_STATUS : status, runStatus)} />
      {isStoppable && (
        <Button size="sm" onPress={onStop} aria-label={`Stop cell ${cellName}`}>
          Stop
        </Button>
      )}
      {textAction ?? (
        <Button size="sm" isDisabled={!isHydrated} onPress={onRun} aria-label={`Run cell ${cellName}`}>
          Run
        </Button>
      )}
      <CellMenu cellName={cellName} actions={authoring.actions} />
    </header>
  );
}

/** The run status, with a short form on a phone so the name keeps its room beside Run. */
function StatusText({status}: {status: CellStatus}) {
  return (
    <span className={cellStatus({tone: status.tone})} role="status">
      <span className={statusFull}>{status.text}</span>
      <span className={statusShort}>{status.shortText}</span>
    </span>
  );
}

/** The cell's problems as text, readable without hovering an underline, which touch screens can't do. */
function ProblemList({problems}: {problems: readonly CellProblem[]}) {
  if (problems.length === 0) {
    return undefined;
  }
  return (
    <ul className={problemList} aria-label="Type errors">
      {problems.map(problem => (
        <li className={problemItem} key={`${problem.from}:${problem.code}:${problem.message}`}>
          <span className={problemLocation}>
            {problem.line}:{problem.column}
          </span>
          <span>{problem.message}</span>
          {problem.code !== undefined && <span className={problemCode}>{problem.code}</span>}
        </li>
      ))}
    </ul>
  );
}

function CellOutput({run, figure}: {run: CellRun; figure: ReactNode | undefined}) {
  if (run.status === 'idle') {
    return <p className={outputPlaceholder}>{RUN_HINT}</p>;
  }
  if (run.status === 'skipped') {
    return (
      <p className={outputNotice}>
        Skipped because cell <code>{run.blockedBy}</code> did not finish.
      </p>
    );
  }
  return (
    <div className={outputBody}>
      {/* A stop the reader made says so in the status, in place of the runtime's words. */}
      {run.error !== undefined && run.stop !== 'stopped' && <pre className={outputError}>{run.error}</pre>}
      {figure}
      <RunExports run={run} figure={figure} />
      {run.logs.length > 0 && <ConsoleLog run={run} />}
    </div>
  );
}

/** The values the run exports, less the default when the figure already shows it. */
function RunExports({run, figure}: {run: CellRun; figure: ReactNode | undefined}) {
  const exports = figure === undefined ? run.exports : run.exports.filter(entry => entry.name !== 'default');
  if (exports.length > 0) {
    return <ExportList exports={exports} />;
  }
  return run.status === 'finished' && figure === undefined ? (
    <p className={outputPlaceholder}>No exports.</p>
  ) : undefined;
}

function ExportList({exports}: {exports: CellRun['exports']}) {
  return (
    <div role="group" aria-label="Exports">
      <span className={outputSectionLabel}>Exports</span>
      <ul>
        {exports.map(entry => (
          <li className={valueRow} key={entry.name}>
            <span className={valueLabel}>{entry.name}</span>
            <span className={valuePreview}>{entry.preview}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The console log, with a line for the oldest entries it left out. */
function ConsoleLog({run}: {run: CellRun}) {
  return (
    <div role="group" aria-label="Console">
      <span className={outputSectionLabel}>Console</span>
      <ol className={logList} tabIndex={0} aria-label="Console output">
        {run.omittedLogs > 0 && (
          <li className={logLine({level: 'info'})}>
            … {run.omittedLogs} earlier {run.omittedLogs === 1 ? 'line' : 'lines'}
          </li>
        )}
        {run.logs.map((entry, index) => (
          // A run's log only grows, so a line's place is a stable identity.
          <li className={logLine({level: entry.level})} key={index}>
            {entry.text}
          </li>
        ))}
      </ol>
    </div>
  );
}

/*
 * Styles.
 */

const cell = css({
  display: 'flex',
  flexDirection: 'column',
  minWidth: 'none',
  backgroundColor: 'surface',
  borderWidth: 'control',
  borderStyle: 'solid',
  borderColor: 'border',
  borderRadius: 'card',
  _moreContrast: {borderWidth: 'control.more'}
});

const cellHeader = css({
  display: 'flex',
  alignItems: 'center',
  gap: 'cell.gap',
  paddingBlock: 'cell.block',
  paddingInline: 'cell.inline',
  borderBottomWidth: 'control',
  borderBottomStyle: 'solid',
  borderBottomColor: 'border',
  narrowDown: {gap: 'cell.gap.narrow'}
});

const cellStatus = cva({
  base: {
    flex: '1 1 0',
    minWidth: 'none',
    overflow: 'hidden',
    fontSize: 'status',
    // Every digit as wide as the next, so "Ran in 3 ms" after "8 ms" draws the same width.
    fontVariantNumeric: 'tabular-nums',
    textAlign: 'end',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap'
  },
  variants: {
    tone: {
      muted: {color: 'text.muted'},
      busy: {color: 'accent'},
      ok: {color: 'success'},
      error: {color: 'danger'}
    }
  }
});

const statusFull = css({narrowDown: {display: 'none'}});

const statusShort = css({display: 'none', narrowDown: {display: 'inline'}});

/** Clips the editor to the cell's rounded corners. The header stays unclipped for its popovers. */
const cellBody = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  overflow: 'hidden',
  borderBottomRadius: 'cardBody',
  [SPLIT_COLUMN]: {gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 2fr)'}
});

const cellSource = css({display: 'flex', flexDirection: 'column', minWidth: 'none'});

const textBody = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'output.gap',
  minWidth: 'none',
  padding: 'output'
});

const problemList = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'problems.gap',
  paddingBlock: 'problems.block',
  paddingInline: 'cell.inline',
  borderTopWidth: 'control',
  borderTopStyle: 'solid',
  borderTopColor: 'border',
  fontSize: 'code'
});

const problemItem = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  columnGap: 'problems.column',
  color: 'text',
  // A type mismatch's message spans lines, with its detail under it.
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere'
});

const problemLocation = css({fontFamily: 'code', color: 'danger'});

const problemCode = css({fontFamily: 'code', color: 'text.muted'});

const output = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'output.gap',
  padding: 'output',
  borderTopWidth: 'control',
  borderTopStyle: 'solid',
  borderTopColor: 'border',
  [SPLIT_COLUMN]: {
    borderTopWidth: 'none',
    borderLeftWidth: 'control',
    borderLeftStyle: 'solid',
    borderLeftColor: 'border'
  }
});

const outputLabel = css({fontSize: 'caption', color: 'text.muted'});

const outputBody = css({display: 'flex', flexDirection: 'column', gap: 'output.section'});

const outputPlaceholder = css({fontSize: 'note', color: 'text.muted'});

const outputNotice = css({fontSize: 'code', color: 'warning'});

const outputSectionLabel = css({
  display: 'block',
  marginBottom: 'output.label',
  fontSize: 'caption',
  color: 'text.muted'
});

const outputError = css({
  padding: 'output.error',
  borderLeftWidth: 'errorBar',
  borderLeftStyle: 'solid',
  borderLeftColor: 'danger',
  color: 'danger',
  fontFamily: 'code',
  fontSize: 'log',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere'
});

const valueRow = css({
  display: 'flex',
  alignItems: 'baseline',
  gap: 'valueRow.gap',
  minWidth: 'none',
  minHeight: 'pointerTarget',
  paddingBlock: 'valueRow.block',
  fontFamily: 'code',
  fontSize: 'log',
  lineHeight: 'body',
  color: 'text'
});

const valueLabel = css({
  flexShrink: '0',
  color: 'syntax.type',
  _after: {content: "' ='", color: 'text.muted'}
});

const valuePreview = css({
  minWidth: 'none',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap'
});

const logList = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'log',
  maxHeight: 'log',
  overflowY: 'auto',
  overscrollBehavior: 'contain'
});

const logLine = cva({
  base: {
    fontFamily: 'code',
    fontSize: 'log',
    lineHeight: 'body',
    color: 'text',
    // A logged value can be long or span lines, as a stack trace does.
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere'
  },
  variants: {
    level: {
      log: {},
      info: {},
      warn: {color: 'warning'},
      error: {color: 'danger'},
      debug: {color: 'text.muted'}
    }
  }
});

/*
 * Helpers.
 */

/**
 * Whether the run under way has gone on past `STILL_RUNNING_MS`.
 * @sideEffect Times the run.
 */
function useIsLongRunning(runStatus: CellRun['status']): boolean {
  const [isLong, setIsLong] = useState(false);
  useEffect(() => {
    if (runStatus !== 'running') {
      return undefined;
    }
    const timer = window.setTimeout(() => setIsLong(true), STILL_RUNNING_MS);
    return () => {
      window.clearTimeout(timer);
      setIsLong(false);
    };
  }, [runStatus]);
  return runStatus === 'running' && isLong;
}

/**
 * The status the header shows, changed only when there's something new to tell, so a quick run never
 * flashes "Running…" and a playing clock's runs don't churn a status a screen reader reads out.
 * @sideEffect Schedules the status's later changes, and cancels them on unmount.
 */
function useSettledStatus(status: CellStatus, runStatus: CellRun['status']): CellStatus {
  const [shown, setShown] = useState(status);
  const [settler] = useState(() => createStatusSettler<CellStatus>(setShown));
  const {text, shortText, tone} = status;
  const phase = computeStatusPhase(tone, runStatus);
  useEffect(() => {
    settler.update({text, shortText, tone}, phase);
  }, [settler, text, shortText, tone, phase]);
  useEffect(() => settler.dispose, [settler]);
  return shown;
}

function computeStatusPhase(tone: CellStatus['tone'], runStatus: CellRun['status']): StatusPhase {
  if (tone === 'busy') {
    return 'busy';
  }
  return runStatus === 'finished' && tone !== 'error' ? 'finished' : 'other';
}
