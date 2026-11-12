import type {Cell, CellLanguage} from '@typerionlabs/format';
import type {ControlValue} from '@typerionlabs/runtime';
import {Button, useIsHydrated} from '@typerionlabs/ui';
import {useEffect, useEffectEvent, useId, useState} from 'react';
import type {ComponentProps, ReactNode} from 'react';

import {BlockerName} from '#/BlockerName.tsx';
import {CellControls} from '#/CellControls.tsx';
import {CellHeading} from '#/CellHeading.tsx';
import type {CellAuthoring} from '#/CellHeading.tsx';
import {CellMenu} from '#/CellMenu.tsx';
import type {CellProblem} from '#/cellProblems.ts';
import {ConsoleLogList, useIsLongRunning} from '#/cellRuntimeView.tsx';
import {computeCellStatus} from '#/cellStatus.ts';
import type {CellStatus} from '#/cellStatus.ts';
import {NotebookExportsBadge} from '#/NotebookExportsBadge.tsx';
import {OutputBoundary} from '#/OutputBoundary.tsx';
import {PackageCostNote} from '#/PackageCostNote.tsx';
import type {CellRun, PackageCost} from '#/runStates.ts';
import {createStatusSettler} from '#/statusSettler.ts';
import type {StatusPhase} from '#/statusSettler.ts';
import {TextProse} from '#/TextProse.tsx';
import type {PreparedTextTemplate, TextMarks} from '#/textTemplate.ts';
import type {DataGridActions} from '#/types/dataGrid.ts';
import type {CellEditorLinks, CellSourceView} from '#/types/source.ts';
import {css, cva} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const STILL_RUNNING_STATUS: CellStatus = {text: 'Still running', shortText: 'Running…', tone: 'busy'};

/** How to run a cell, which every empty output says the same way. */
const RUN_HINT = 'Run this cell with Run or ⌘/Ctrl+Enter.';

/** From this width of the notebook's column, a cell sets its output beside its code. */
const SPLIT_COLUMN = '@article/split';

/*
 * Components.
 */

/** One notebook cell, with prose for text and a pluggable source surface beside code output. */
export function CellView(props: {
  readonly cell: Pick<Cell, 'name' | 'language' | 'source'>;
  /** Called only when source is visible, with the links owned by the current surface. */
  readonly renderSource: (links: CellEditorLinks) => ReactNode;
  readonly links: CellEditorLinks;
  readonly problems: readonly CellProblem[];
  readonly run: CellRun;
  /** Why the last press of Run in this cell did nothing. */
  readonly runBlock: string | undefined;
  readonly edits: 'edited' | 'unedited';
  /** The names the notebook shares, given only to the cell whose exports they are. */
  readonly notebookExports: readonly string[] | undefined;
  /** A view cell's frame, which draws where its output shows, with its controls in its figure. */
  readonly renderView: ((controls: ReactNode) => ReactNode) | undefined;
  /** The frame the cell's figure draws in, which its exports' list doesn't repeat as text. */
  readonly figure: ReactNode | undefined;
  /** What the cell's first run downloaded for its packages, shown to its author only. */
  readonly packageCost?: PackageCost | undefined;
  readonly onRevealProblem?: (problem: CellProblem) => void;
  readonly dataActions?: DataGridActions | undefined;
  readonly authoring: CellAuthoring;
  readonly marks?: TextMarks;
  readonly anchorPrefix?: string;
  readonly onTemplateChange?: (template: PreparedTextTemplate | undefined) => void;
  /** Stops the cell's run under way. */
  readonly onStop: () => void;
  readonly onControlChange: (controlId: number, value: ControlValue) => void;
}) {
  if (props.cell.language === 'md') {
    return <TextCellView {...props} />;
  }
  const {
    cell: sourceCell,
    problems,
    renderSource,
    links,
    run,
    runBlock,
    edits,
    notebookExports,
    renderView,
    figure,
    packageCost,
    onRevealProblem,
    dataActions,
    authoring,
    onStop,
    onControlChange
  } = props;
  return (
    <article className={cell} aria-label={`Cell ${sourceCell.name}`}>
      <CellHeader
        cellName={sourceCell.name}
        language={sourceCell.language}
        status={computeCellStatus(problems, run, edits)}
        run={run}
        authoring={authoring}
        notebookExports={notebookExports}
        dataActions={dataActions}
        onRun={links.onRun}
        onStop={onStop}
      />
      <div className={cellBody}>
        <div className={cellSource}>
          {renderSource(links)}
          <ProblemList problems={problems} onReveal={onRevealProblem} onApplyFix={links.onApplyFix} />
        </div>
        <CellOutputArea
          cellName={sourceCell.name}
          run={run}
          runBlock={runBlock}
          renderView={renderView}
          figure={figure}
          packageCost={packageCost}
          onControlChange={onControlChange}
        />
      </div>
    </article>
  );
}

/** The runtime's output and controls, independent of the cell's source editor. */
function CellOutputArea({
  cellName,
  run,
  runBlock,
  renderView,
  figure,
  packageCost,
  onControlChange
}: {
  readonly cellName: string;
  readonly run: CellRun;
  readonly runBlock: string | undefined;
  readonly renderView: ((controls: ReactNode) => ReactNode) | undefined;
  readonly figure: ReactNode | undefined;
  readonly packageCost: PackageCost | undefined;
  readonly onControlChange: (controlId: number, value: ControlValue) => void;
}) {
  const controls =
    run.controls.length === 0 ? undefined : (
      <CellControls cellName={cellName} controls={run.controls} onChange={onControlChange} />
    );
  return (
    <section className={output} aria-label={`Output of cell ${cellName}`}>
      <span className={outputLabel}>Output</span>
      {runBlock !== undefined && (
        <p className={outputNotice} role="alert">
          {runBlock}
        </p>
      )}
      <OutputBoundary cellName={cellName} drawnFrom={[run.controls, run.display, run.error]}>
        {renderView === undefined && controls}
        {renderView?.(controls)}
        <CellOutput run={run} figure={figure} />
      </OutputBoundary>
      {/* Last, so the output an author already sees never moves when the note arrives after a rerun. */}
      <PackageCostNote cost={packageCost} />
    </section>
  );
}

type CellViewProps = ComponentProps<typeof CellView>;

function TextCellView(props: CellViewProps) {
  const {
    cell: sourceCell,
    renderSource,
    problems,
    onRevealProblem,
    run,
    edits,
    links,
    authoring,
    onStop,
    onControlChange
  } = props;
  const {name: cellName, source: initialSource} = sourceCell;
  const [mode, setMode] = useState<'article' | 'editing' | 'opening'>(() =>
    initialSource.trim() === '' ? 'editing' : 'article'
  );
  const actionId = useId();
  const isEditing = mode !== 'article';
  const isHydrated = useIsHydrated();
  const startEditing = (): void => {
    links.onFocusRequested?.();
    setMode(links.onFocusRequested === undefined ? 'opening' : 'editing');
  };
  const revealEditor = useEffectEvent(() => {
    setMode('editing');
  });
  const {subscribeToReveals} = links;
  useEffect(() => subscribeToReveals?.(revealEditor), [subscribeToReveals]);
  const finishEditing = (): void => {
    setMode('article');
    document.getElementById(actionId)?.focus();
    if (run.status === 'idle') {
      links.onRun();
    }
  };
  const handleViewChange = (editor: CellSourceView | undefined): void => {
    links.onViewChange(editor);
    if (editor !== undefined && mode === 'opening') {
      setMode('editing');
      editor.focus();
    }
  };
  const controls =
    run.controls.length === 0 ? undefined : (
      <CellControls cellName={cellName} controls={run.controls} onChange={onControlChange} />
    );
  const prose = renderTextProse(props, isEditing ? 'editing' : 'article');
  const runOutput = renderTextRunOutput(props, controls);
  return (
    <article className={cell} aria-label={`Cell ${cellName}`}>
      <CellHeader
        cellName={cellName}
        language="md"
        status={computeCellStatus(problems, run, edits)}
        run={run}
        authoring={authoring}
        notebookExports={undefined}
        dataActions={undefined}
        onRun={links.onRun}
        onStop={onStop}
        textAction={
          <Button
            id={actionId}
            size="sm"
            isDisabled={!isHydrated}
            onPress={isEditing ? finishEditing : startEditing}
            aria-label={`${isEditing ? 'Finish editing' : 'Edit'} text of cell ${cellName}`}
          >
            {isEditing ? 'Done' : 'Edit'}
          </Button>
        }
      />
      {isEditing ? (
        <div className={cellBody}>
          <div className={cellSource}>
            {renderSource({...links, onRun: finishEditing, onViewChange: handleViewChange})}
            <ProblemList problems={problems} onReveal={onRevealProblem} onApplyFix={links.onApplyFix} />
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
          <ProblemList problems={problems} onReveal={onRevealProblem} onApplyFix={links.onApplyFix} />
          {runOutput}
        </div>
      )}
    </article>
  );
}

function renderTextProse(
  {cell: {source: initialSource}, run, marks, anchorPrefix, onTemplateChange}: CellViewProps,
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

function renderTextRunOutput(
  {cell: {name: cellName}, run, runBlock, renderView, figure}: CellViewProps,
  controls: ReactNode
) {
  const waitingForFile = readWaitingFile(run);
  const error = readOutputError(run);
  return (
    <>
      {runBlock !== undefined && (
        <p className={outputNotice} role="alert">
          {runBlock}
        </p>
      )}
      <OutputBoundary cellName={cellName} drawnFrom={[run.controls, run.display, run.error]}>
        {renderView === undefined && controls}
        {renderView?.(controls)}
        {figure}
        {waitingForFile !== undefined && <FileWaitNotice cellName={waitingForFile} />}
        {run.status === 'skipped' && run.waitingForFile === undefined && (
          <p className={outputNotice}>
            Skipped because <BlockerName blockedBy={run.blockedBy} /> did not finish.
          </p>
        )}
        {error !== undefined && <pre className={outputError}>{error}</pre>}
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
  run,
  authoring,
  notebookExports,
  dataActions,
  onRun,
  onStop,
  textAction
}: {
  cellName: string;
  language: CellLanguage;
  status: CellStatus;
  run: CellRun;
  authoring: CellAuthoring;
  notebookExports: readonly string[] | undefined;
  dataActions: DataGridActions | undefined;
  onRun: () => void;
  onStop: () => void;
  textAction?: ReactNode;
}) {
  const isStoppable = useIsLongRunning(run) && language === 'py';
  // Run is a React handler, so it waits for hydration rather than doing nothing before it.
  const isHydrated = useIsHydrated();
  return (
    <header className={cellHeader}>
      <CellHeading cellName={cellName} language={language} authoring={authoring} />
      {renderExportsMarker(notebookExports)}
      <StatusText status={useSettledStatus(isStoppable ? STILL_RUNNING_STATUS : status, run.status)} />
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
      <CellMenu
        cellName={cellName}
        actions={authoring.actions}
        dataActions={language === 'data' ? (dataActions ?? 'loading') : undefined}
        notebookExports={notebookExports}
      />
    </header>
  );
}

/** The run status, with a short form on a phone so the name keeps its room beside Run. */
function StatusText({status}: {status: CellStatus}) {
  return (
    <span className={cellStatus({tone: status.tone})} role="status" title={status.text}>
      <span className={statusFull}>{status.text}</span>
      <span className={statusShort}>{status.shortText}</span>
    </span>
  );
}

/** The cell's problems as text, readable without hovering an underline, which touch screens can't do. */
function ProblemList({
  problems,
  onReveal,
  onApplyFix
}: {
  problems: readonly CellProblem[];
  onReveal: ((problem: CellProblem) => void) | undefined;
  onApplyFix: CellEditorLinks['onApplyFix'];
}) {
  if (problems.length === 0) {
    return undefined;
  }
  return (
    <ul className={problemList} aria-label="Type errors">
      {problems.map(problem => (
        <li className={problemItem} key={`${problem.from}:${problem.code}:${problem.message}`}>
          <span className={problemLocation}>
            {onReveal === undefined ? (
              `${problem.line}:${problem.column}`
            ) : (
              <Button
                variant="quiet"
                size="sm"
                onPress={() => onReveal(problem)}
                aria-label={`Reveal ${problem.message}`}
              >
                {problem.line}:{problem.column}
              </Button>
            )}
          </span>
          <span>{problem.message}</span>
          {problem.code !== undefined && <span className={problemCode}>{problem.code}</span>}
          {onApplyFix !== undefined && (problem.fixes ?? []).length > 0 && (
            <span className={problemFixes}>
              {(problem.fixes ?? []).map(fix => (
                <Button key={fix.title} size="sm" onPress={() => onApplyFix(problem, fix)}>
                  {fix.title}
                </Button>
              ))}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function FileWaitNotice({cellName}: {cellName: string}) {
  return (
    <p className={outputNotice}>
      Choose a file in cell <code>{cellName}</code> to run this cell.
    </p>
  );
}

function CellOutput({run, figure}: {run: CellRun; figure: ReactNode | undefined}) {
  if (run.status === 'idle') {
    return <p className={outputPlaceholder}>{RUN_HINT}</p>;
  }
  const waitingForFile = readWaitingFile(run);
  if (waitingForFile !== undefined) {
    return (
      <>
        <FileWaitNotice cellName={waitingForFile} />
        {run.logs.length > 0 && <ConsoleLog run={run} />}
      </>
    );
  }
  if (run.status === 'skipped') {
    return (
      <p className={outputNotice}>
        Skipped because <BlockerName blockedBy={run.blockedBy} /> did not finish.
      </p>
    );
  }
  const error = readOutputError(run);
  return (
    <div className={outputBody}>
      {error !== undefined && <pre className={outputError}>{error}</pre>}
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
      <ConsoleLogList run={run} />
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

/** The container a header's parts give way by: the name first, then the exports badge, never the status. */
const cellHeader = css({
  containerName: 'cellHeader',
  containerType: 'inline-size',
  // A container is its own stack, so it keeps the level a rename's note under it had over the body.
  position: 'relative',
  zIndex: 'popup',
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
    // Gives way only once the name is at its minimum, and then truncates. Its title holds the whole.
    flex: '1 1 auto',
    minWidth: 'none',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    fontSize: 'status',
    // Every digit as wide as the next, so "Ran in 3 ms" after "8 ms" draws the same width.
    fontVariantNumeric: 'tabular-nums',
    textAlign: 'end',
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

const statusFull = css({'@cellHeader/fullLabelsDown': {display: 'none'}});

const statusShort = css({display: 'none', '@cellHeader/fullLabelsDown': {display: 'inline'}});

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
  fontSize: 'code',
  _pointerCoarse: {gap: 'problems.coarseRow'}
});

const problemItem = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  columnGap: 'problems.column',
  color: 'text',
  // A type mismatch's message spans lines, with its detail under it.
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  _pointerCoarse: {rowGap: 'problems.coarseRow'}
});

const problemLocation = css({fontFamily: 'code', color: 'danger'});

const problemCode = css({fontFamily: 'code', color: 'text.muted'});

/** A problem's fixes, on their own row under its message, wrapping as the width allows. */
const problemFixes = css({
  display: 'flex',
  flexWrap: 'wrap',
  gap: 'problems.gap',
  flexBasis: 'fill',
  _pointerCoarse: {rowGap: 'problems.coarseRow'}
});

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
  borderLeftWidth: 'tonedEdge',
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

/*
 * Helpers.
 */

/** The badge on the cell whose exports are the notebook's, and nothing on any other. */
function renderExportsMarker(names: readonly string[] | undefined): ReactNode {
  if (names === undefined) {
    return undefined;
  }
  return <NotebookExportsBadge names={names} importText={undefined} />;
}

function readWaitingFile(run: CellRun): string | undefined {
  if (run.waitingForFile === undefined || run.status === 'running' || run.stop === 'stopped') {
    return undefined;
  }
  return run.waitingForFile;
}

/** Stops and file waits already explain why the body did not finish. */
function readOutputError(run: CellRun): string | undefined {
  if (run.error === undefined || run.stop === 'stopped' || run.waitingForFile !== undefined) {
    return undefined;
  }
  return run.error;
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
