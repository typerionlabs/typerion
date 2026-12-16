import type {Cell, CellLanguage} from '@typerionlabs/format';
import {listTextPlaceholders} from '@typerionlabs/format/cells';
import {isDataCell, isTextCell, LANGUAGES} from '@typerionlabs/format/languages';
import type {TextMarks} from '@typerionlabs/format/notebook-text';
import type {PreparedTextTemplate} from '@typerionlabs/format/text-preparation';
import type {ControlValue, RuntimeHost} from '@typerionlabs/runtime';
import {
  announce,
  Button,
  hiddenGlyph,
  Icon,
  playGlyph,
  Tooltip,
  useIsHydrated,
  useMediaQuery
} from '@typerionlabs/ui';
import {INLINE_CODE_CLASS} from '@typerionlabs/ui/inline-code';
import {useEffect, useEffectEvent, useId, useRef, useState} from 'react';
import type {ComponentProps, ReactNode, RefObject} from 'react';

import {ArticleProse} from '#/ArticleProse.tsx';
import {BlockerName} from '#/BlockerName.tsx';
import {CellControls} from '#/CellControls.tsx';
import {CellHeading} from '#/CellHeading.tsx';
import type {CellAuthoring} from '#/CellHeading.tsx';
import {CellMenu} from '#/CellMenu.tsx';
import {checkCellProblemIsShownAsError, checkProblemsStopRun, listNamedProblems} from '#/cellProblems.ts';
import type {CellProblem} from '#/cellProblems.ts';
import {checkShouldShowRunHint, ConsoleLogList, useIsLongRunning} from '#/cellRuntimeView.tsx';
import {computeCellStatus} from '#/cellStatus.ts';
import type {CellStatus} from '#/cellStatus.ts';
import {computeChangeMarkName} from '#/changeMarks.ts';
import {DiagnosticText} from '#/DiagnosticText.tsx';
import {RunHint} from '#/EditorKeyboardHint.tsx';
import {useCellAnchor} from '#/lib/cellAnchor.ts';
import {HELD_OUTPUT, heldOutputStyles} from '#/lib/controlAnchors.ts';
import {HEADER_WORD} from '#/lib/headerText.ts';
import type {NotebookExports} from '#/notebookExports.ts';
import {NotebookExportsBadge} from '#/NotebookExportsBadge.tsx';
import {OutputBoundary} from '#/OutputBoundary.tsx';
import {OutputOverlay} from '#/OutputOverlay.tsx';
import {PackageCostNote} from '#/PackageCostNote.tsx';
import {ResultOutput} from '#/ResultOutput.tsx';
import type {CellRun, CellTurn, PackageCost} from '#/runStates.ts';
import {useRuntimeLoad} from '#/runtimeLoadContext.tsx';
import type {ChangeMark} from '#/state/cells.ts';
import {BUSY_DELAY_MS, createStatusSettler} from '#/statusSettler.ts';
import type {StatusPhase} from '#/statusSettler.ts';
import {TextProse} from '#/TextProse.tsx';
import type {DataGridActions} from '#/types/dataGrid.ts';
import type {CellEditorLinks, CellSourceView} from '#/types/source.ts';
import {useValueInspection} from '#/valueInspection.ts';
import type {ValueInspection} from '#/valueInspection.ts';
import {ValueInspector} from '#/ValueInspector.tsx';
import {css, cva} from '#styled-system/css/index.js';
import {token} from '#styled-system/tokens/index.js';

/*
 * Types.
 */

type EmptyOutput = 'shown' | 'hidden';

type RunHintVisibility = 'shown' | 'hidden';

/** The header's status as it shows, settled through quick reruns. */
type ShownStatus = {
  readonly status: CellStatus;
  readonly isStoppable: boolean;
  /** `held` while a quick rerun keeps the last settled status in place of its busy one. */
  readonly busy: 'shown' | 'held';
};

/*
 * Constants.
 */

const STILL_RUNNING_STATUS: CellStatus = {
  text: 'Still running',
  shortText: 'Running…',
  shortKind: 'word',
  tone: 'busy',
  isSilent: true
};

const QUIET_TEXT_STATUS: CellStatus = {
  text: '',
  shortText: '',
  shortKind: 'word',
  tone: 'muted',
  isSilent: true
};

const HIDDEN_IN_READ = 'Hidden in read mode';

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
  readonly turn?: CellTurn;
  /** Why the last press of Run in this cell did nothing. */
  readonly runBlock: string | undefined;
  /** Who just changed the cell in a version saved elsewhere, until the mark expires. */
  readonly changeMark?: ChangeMark | undefined;
  /** The line the cell shows in place of its error while an empty file input holds it. */
  readonly fileWait?: string | undefined;
  readonly edits: 'edited' | 'unedited';
  /** What the notebook shares, given only to the cell whose exports they are. */
  readonly notebookExports: NotebookExports | undefined;
  /**
   * Whether an empty output shows how to run the cell. A notebook says it once, in its first code
   * cell, and its space stays reserved either way.
   */
  readonly runHint?: 'shown' | 'hidden';
  /** A view cell's frame, which draws where its output shows, above its controls. */
  readonly view: ReactNode;
  /** The frame the cell's figure draws in, which its exports' list doesn't repeat as text. */
  readonly figure: ReactNode | undefined;
  /** What the cell's first run downloaded for its packages, shown to its author only. */
  readonly packageCost?: PackageCost | undefined;
  readonly onRevealProblem?: (problem: CellProblem) => void;
  /** Shows another cell's first error, where a press of "Waiting on" that cell goes. */
  readonly onRevealCellError?: (cellName: string) => void;
  readonly dataActions?: DataGridActions | undefined;
  readonly authoring: CellAuthoring;
  readonly marks?: TextMarks;
  readonly prepared?: PreparedTextTemplate;
  readonly anchorPrefix?: string;
  readonly onTemplateChange?: (template: PreparedTextTemplate | undefined) => void;
  /** Stops the cell's run under way. */
  readonly onStop: () => void;
  readonly onControlChange: (controlId: number, value: ControlValue) => void;
  readonly onInspectValue: RuntimeHost['inspectValue'];
}) {
  const anchor = useCellAnchor<HTMLElement>(props.cell.name);
  if (isTextCell(props.cell)) {
    return <TextCellView {...props} anchor={anchor} />;
  }
  return <CodeCellView {...props} anchor={anchor} />;
}

/** A code or data cell: its source, and beside a code cell's source, its output. */
function CodeCellView(
  props: CellViewProps & {readonly anchor: {id: string; ref: RefObject<HTMLElement | null>}}
) {
  const {
    anchor,
    cell: sourceCell,
    problems,
    renderSource,
    links,
    run,
    runBlock,
    fileWait,
    edits,
    notebookExports,
    view,
    figure,
    packageCost,
    onRevealProblem,
    dataActions,
    authoring,
    changeMark,
    onStop,
    onControlChange,
    onInspectValue
  } = props;
  const status = computeCellStatus(problems, run, edits, sourceCell.language, props.turn);
  const shown = useShownStatus(status, run, props.turn, sourceCell.language);
  return (
    <article {...anchor} className={cell} aria-label={`Cell ${sourceCell.name}`}>
      <CellHeader
        cellName={sourceCell.name}
        language={sourceCell.language}
        status={status}
        shown={shown}
        onStatusPress={computeStatusPress(status, props)}
        authoring={authoring}
        changeMark={changeMark}
        notebookExports={notebookExports}
        dataActions={dataActions}
        onRun={links.onRun}
        onStop={onStop}
      />
      <div className={cellBody} data-language={sourceCell.language}>
        <div className={cellSource}>
          {renderSource(links)}
          <ProblemList problems={problems} onReveal={onRevealProblem} onApplyFix={links.onApplyFix} />
          {isDataCell(sourceCell) && (
            <>
              {runBlock !== undefined && (
                <p
                  className={outputNotice}
                  role="note"
                  aria-label={`Run stopped for cell ${sourceCell.name}`}
                >
                  {runBlock}
                </p>
              )}
              {run.error !== undefined && <CellError cellName={sourceCell.name} error={run.error} />}
            </>
          )}
        </div>
        {!isDataCell(sourceCell) && (
          <CellOutputArea
            cellName={sourceCell.name}
            run={run}
            reason={readCellResultReason(props)}
            turn={props.turn}
            runCaption={readRunCaption(shown, run)}
            runBlock={runBlock}
            fileWait={fileWait}
            runHint={props.runHint ?? 'shown'}
            view={view}
            figure={figure}
            packageCost={packageCost}
            onControlChange={onControlChange}
            onInspectValue={onInspectValue}
          />
        )}
      </div>
    </article>
  );
}

/**
 * The runtime's output and controls, independent of the cell's source editor.
 * A view owns its empty state so completion never removes an extra row below it.
 */
function CellOutputArea({
  cellName,
  run,
  reason,
  turn,
  runCaption,
  runBlock,
  fileWait,
  runHint,
  view,
  figure,
  packageCost,
  onControlChange,
  onInspectValue
}: {
  readonly cellName: string;
  readonly reason: string | undefined;
  readonly turn: CellTurn | undefined;
  readonly runCaption: 'updating' | 'settled';
  readonly run: CellRun;
  readonly runBlock: string | undefined;
  readonly fileWait: string | undefined;
  readonly runHint: RunHintVisibility;
  readonly view: ReactNode;
  readonly figure: ReactNode | undefined;
  readonly packageCost: PackageCost | undefined;
  readonly onControlChange: (controlId: number, value: ControlValue) => void;
  readonly onInspectValue: RuntimeHost['inspectValue'];
}) {
  const inspection = useValueInspection(onInspectValue, useRuntimeLoad());
  const controls =
    run.controls.length === 0 ? undefined : (
      <CellControls cellName={cellName} controls={run.controls} onChange={onControlChange} />
    );
  return (
    <ResultOutput
      cellName={cellName}
      run={run}
      reason={reason}
      turn={turn}
      runCaption={runCaption}
      captionWord={readCaptionWord(run, view, figure)}
      className={output}
    >
      {runBlock !== undefined && (
        <p className={outputNotice} role="note" aria-label={`Run stopped for cell ${cellName}`}>
          {runBlock}
        </p>
      )}
      <OutputBoundary cellName={cellName} drawnFrom={[run.controls, run.display, run.error]}>
        {view}
        <CellOutput
          cellName={cellName}
          run={run}
          fileWait={fileWait}
          figure={figure}
          inspection={inspection}
          emptyOutput={view === undefined ? 'shown' : 'hidden'}
          runHint={runHint}
        />
        {controls}
      </OutputBoundary>
      {/* Last, so the output an author already sees never moves when the note arrives after a rerun. */}
      <PackageCostNote cost={packageCost} />
    </ResultOutput>
  );
}

type CellViewProps = ComponentProps<typeof CellView>;

function TextCellView(
  props: CellViewProps & {readonly anchor: {id: string; ref: RefObject<HTMLElement | null>}}
) {
  const {
    cell: sourceCell,
    renderSource,
    problems,
    onRevealProblem,
    run,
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
  const textStatus = computeTextCellStatus(props);
  const shownTextStatus = useShownStatus(textStatus, run, props.turn, 'md');
  return (
    <article {...props.anchor} className={cell} aria-label={`Cell ${cellName}`}>
      <CellHeader
        cellName={cellName}
        language="md"
        status={textStatus}
        shown={shownTextStatus}
        onStatusPress={computeStatusPress(textStatus, props)}
        authoring={authoring}
        changeMark={props.changeMark}
        notebookExports={undefined}
        dataActions={undefined}
        onRun={links.onRun}
        onStop={onStop}
        textAction={
          <Button
            id={actionId}
            size="sm"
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
          <ResultOutput
            cellName={cellName}
            run={run}
            language="md"
            prepared={props.prepared}
            reason={readCellResultReason(props)}
            turn={props.turn}
            className={output}
          >
            {prose}
            {runOutput}
          </ResultOutput>
        </div>
      ) : (
        <div
          className={textBody}
          onClick={event => {
            if (event.target === event.currentTarget) {
              startEditing();
            }
          }}
        >
          <OutputOverlay
            cellName={cellName}
            run={run}
            language="md"
            prepared={props.prepared}
            reason={readCellResultReason(props)}
            turn={props.turn}
          >
            {/* The header's Edit is the accessible control. A prose tap is only a pointer convenience. */}
            <div
              className={heldProse}
              {...HELD_OUTPUT}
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
          </OutputOverlay>
        </div>
      )}
    </article>
  );
}

function renderTextProse(
  {cell: {source: initialSource}, run, marks, prepared, anchorPrefix, onTemplateChange}: CellViewProps,
  mode: 'article' | 'editing'
) {
  const Prose = mode === 'editing' ? TextProse : ArticleProse;
  return (
    <>
      {mode === 'article' && initialSource.trim() === '' && (
        <p>
          Tap to write. Markdown, with live values as{' '}
          <code className={INLINE_CODE_CLASS}>
            {'${'}expression{'}'}
          </code>
          .
        </p>
      )}
      <Prose
        source={initialSource}
        output={run.text}
        marks={marks}
        prepared={prepared}
        anchorPrefix={anchorPrefix}
        onTemplateChange={onTemplateChange}
      />
    </>
  );
}

function renderTextRunOutput(
  {cell: {name: cellName}, run, runBlock, fileWait, view, figure}: CellViewProps,
  controls: ReactNode
) {
  const error = readOutputError(run);
  return (
    <>
      {runBlock !== undefined && (
        <p className={outputNotice} role="note" aria-label={`Run stopped for cell ${cellName}`}>
          {runBlock}
        </p>
      )}
      <OutputBoundary cellName={cellName} drawnFrom={[run.controls, run.display, run.error]}>
        {view}
        {figure}
        {controls}
        {fileWait !== undefined && <p className={outputNotice}>{fileWait}</p>}
        {run.status === 'skipped' && run.waitingForFile === undefined && (
          <p className={outputNotice}>
            Skipped because <BlockerName blockedBy={run.blockedBy} /> did not finish.
          </p>
        )}
        {error !== undefined && <CellError cellName={cellName} error={error} />}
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
  shown,
  onStatusPress,
  authoring,
  changeMark,
  notebookExports,
  dataActions,
  onRun,
  onStop,
  textAction
}: {
  cellName: string;
  language: CellLanguage;
  status: CellStatus;
  shown: ShownStatus;
  /** What a press of the status does, when it names something to fix. */
  onStatusPress: (() => void) | undefined;
  authoring: CellAuthoring;
  changeMark: ChangeMark | undefined;
  notebookExports: NotebookExports | undefined;
  dataActions: DataGridActions | undefined;
  onRun: () => void;
  onStop: () => void;
  textAction?: ReactNode;
}) {
  const {status: shownStatus, isStoppable} = shown;
  return (
    <header className={cellHeader} data-status-kind={shownStatus.shortKind}>
      <CellHeading cellName={cellName} language={language} authoring={authoring} />
      {renderExportsMarker(notebookExports)}
      <HiddenInReadMark readParts={authoring.actions.readParts} />
      <ChangeMarkText mark={changeMark} />
      <StatusText status={shownStatus} press={{forText: status.text, onPress: onStatusPress}} />
      {/* The menu sits before Run, so Run keeps the far end, where a hand finds it. */}
      <CellMenu
        cellName={cellName}
        actions={authoring.actions}
        dataActions={computeDataMenuActions(language, dataActions)}
        notebookExports={notebookExports}
      />
      {isStoppable && (
        <Button size="sm" onPress={onStop} aria-label={`Stop cell ${cellName}`}>
          Stop
        </Button>
      )}
      <RunAction cellName={cellName} language={language} textAction={textAction} onRun={onRun} />
    </header>
  );
}

/** A code cell's Run, or a text cell's own action. A data cell runs as it is edited, so it has none. */
function RunAction({
  cellName,
  language,
  textAction,
  onRun
}: {
  cellName: string;
  language: CellLanguage;
  textAction: ReactNode | undefined;
  onRun: () => void;
}) {
  // Run is a React handler, so it waits for hydration rather than doing nothing before it.
  const isHydrated = useIsHydrated();
  if (LANGUAGES[language].kind === 'data') {
    return undefined;
  }
  return textAction ?? <RunButton cellName={cellName} isHydrated={isHydrated} onRun={onRun} />;
}

/**
 * Run waits for hydration and the runtime while keeping its label and icon slot in place. On a phone
 * it is its icon alone, which its tooltip names, as an icon button's is.
 */
function RunButton({
  cellName,
  isHydrated,
  onRun
}: {
  cellName: string;
  isHydrated: boolean;
  onRun: () => void;
}) {
  const isNarrow = useMediaQuery(`(width < ${token('breakpoints.narrow')})`);
  const isReady = useRuntimeLoad() === 'ready';
  const canRun = isHydrated && isReady;
  const name = `Run cell ${cellName}`;
  return (
    <Tooltip label={name} isDisabled={!isNarrow}>
      <Button
        size="sm"
        glyphTone="accent"
        isPending={!canRun}
        onPress={onRun}
        aria-label={name}
        className={runButton}
      >
        <Icon glyph={playGlyph} size="label" />
        <span className={phoneHidden}>Run</span>
      </Button>
    </Tooltip>
  );
}

/**
 * The run status, drawn in a short form on a phone so the name keeps its room beside Run. A word holds
 * its width, and a finished run's timing draws nothing, kept in the title. A status that names
 * something to fix is a button that goes there, named by its whole words.
 */
function StatusText({
  status,
  press
}: {
  status: CellStatus;
  /** The press of the status it is for, which a settling status still showing an earlier one lacks. */
  press: {readonly forText: string; readonly onPress: (() => void) | undefined};
}) {
  const onPress = press.forText === status.text ? press.onPress : undefined;
  // A region that turns live as its text changes may go unheard, so the status never speaks itself.
  useSpokenStatus(status);
  const isDrawn = status.shortKind === 'word';
  const fullParts = isDrawn ? [status.text] : [];
  const shortParts = isDrawn ? [status.shortText] : [];
  const forms = (
    <>
      <span className={statusFull}>
        <StatusParts parts={fullParts} />
      </span>
      <span className={statusShort} aria-hidden>
        <StatusParts parts={shortParts} />
      </span>
    </>
  );
  return (
    <span className={cellStatus({tone: status.tone})} role="status" aria-live="off" title={status.text}>
      {onPress === undefined ? (
        forms
      ) : (
        <Button variant="text" className={statusButton} onPress={onPress}>
          {forms}
        </Button>
      )}
    </span>
  );
}

/**
 * Speaks changed errors through the page's live region. Silent progress keeps the prior error heard,
 * so a refused run does not announce that error twice.
 * @sideEffect Announces to screen readers.
 */
function useSpokenStatus(status: CellStatus): void {
  const text = status.isSilent === true ? undefined : status.text;
  const heard = useRef(text);
  const isPending = status.tone === 'busy';
  useEffect(() => {
    if (isPending) {
      return;
    }
    if (text !== undefined && text !== heard.current) {
      announce(text);
    }
    heard.current = text;
  }, [text, isPending]);
}

/**
 * The globals a cell's body made, which other cells can read but never rerun with, so the cell asks to
 * share them as exports.
 */
function LeakedGlobalsNotice({names}: {names: readonly string[]}) {
  return (
    <p className={outputNotice}>
      This cell sets {names.length === 1 ? 'a global' : 'globals'}:{' '}
      <code className={INLINE_CODE_CLASS}>{names.join(', ')}</code>. Share values with{' '}
      <code className={INLINE_CODE_CLASS}>export</code> instead, so other cells can import them and rerun when
      they change.
    </p>
  );
}

/**
 * A cell's error, named for its cell. Not an alert: the notebook speaks a failure once, naming its cell,
 * and a reader who browses here hears whose error this is.
 */
function CellError({cellName, error}: {cellName: string; error: string}) {
  return (
    <pre className={outputError} role="group" aria-label={`Error of cell ${cellName}`}>
      {error}
    </pre>
  );
}

/** Marks a cell whose code and output read mode both leave out. */
function HiddenInReadMark({readParts}: {readParts: CellAuthoring['actions']['readParts']}) {
  if (readParts.length > 0) {
    return undefined;
  }
  return (
    <span className={hiddenMarker} title={HIDDEN_IN_READ} data-read-hidden>
      <Icon glyph={hiddenGlyph} size="label" label={HIDDEN_IN_READ} />
    </span>
  );
}

/**
 * Who changed the cell elsewhere. A full header cuts the name short, so the status and Run keep their
 * room, and its title names it in full. A phone drops "Changed", so it reads "By Milo".
 */
function ChangeMarkText({mark}: {mark: ChangeMark | undefined}) {
  if (mark === undefined) {
    return undefined;
  }
  const name = computeChangeMarkName(mark.name);
  return (
    <span className={changeMarkText} title={`Changed by ${name}`} data-change-mark>
      <span className={changeMarkChanged}>Changed </span>
      <span className={changeMarkBy}>by </span>
      <span className={changeMarkName}>{name}</span>
    </span>
  );
}

/** A status's parts on one line, after an empty start that holds the line, so a part too wide leaves it. */
function StatusParts({parts}: {parts: readonly string[]}) {
  return (
    <>
      <span className={statusLineStart} />
      {parts.map(part => (
        <span key={part}>
          <span className={statusWord}>{part}</span>
        </span>
      ))}
    </>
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
  const named = listNamedProblems(problems);
  if (named.length === 0) {
    return undefined;
  }
  return (
    <ul className={problemList} aria-label="Type errors">
      {named.map(problem => (
        <li className={problemItem} key={`${problem.from}:${problem.code}:${problem.message}`}>
          <span
            className={problemLocation({tone: checkCellProblemIsShownAsError(problem) ? 'error' : 'muted'})}
          >
            {onReveal === undefined ? (
              `${problem.line}:${problem.column}`
            ) : (
              <Button
                variant="quiet"
                size="sm"
                onPress={() => onReveal(problem)}
                aria-label={`Reveal ${problem.line}:${problem.column}: ${problem.message}`}
              >
                {problem.line}:{problem.column}
              </Button>
            )}
          </span>
          <DiagnosticText message={problem.message} />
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

function CellOutput({
  cellName,
  run,
  fileWait,
  figure,
  inspection,
  emptyOutput,
  runHint
}: {
  cellName: string;
  run: CellRun;
  fileWait: string | undefined;
  figure: ReactNode | undefined;
  inspection: ValueInspection;
  emptyOutput: EmptyOutput;
  runHint: RunHintVisibility;
}) {
  if (run.status === 'idle' && run.error === undefined) {
    return <IdleOutput run={run} emptyOutput={emptyOutput} runHint={runHint} />;
  }
  if (fileWait !== undefined) {
    return (
      <>
        <p className={outputNotice}>{fileWait}</p>
        {run.logs.length > 0 && <ConsoleLog run={run} />}
      </>
    );
  }
  const error = readOutputError(run);
  return (
    <OutputBody emptyOutput={emptyOutput}>
      {run.status === 'skipped' && (
        <p className={outputNotice}>
          Skipped because <BlockerName blockedBy={run.blockedBy} /> did not finish.
        </p>
      )}
      {error !== undefined && <CellError cellName={cellName} error={error} />}
      {figure}
      <RunExports
        cellName={cellName}
        run={run}
        figure={figure}
        inspection={inspection}
        emptyOutput={emptyOutput}
      />
      {run.leakedGlobals.length > 0 && <LeakedGlobalsNotice names={run.leakedGlobals} />}
      {run.logs.length > 0 && <ConsoleLog run={run} />}
    </OutputBody>
  );
}

function IdleOutput({
  run,
  emptyOutput,
  runHint
}: {
  run: CellRun;
  emptyOutput: EmptyOutput;
  runHint: RunHintVisibility;
}) {
  return (
    <OutputBody emptyOutput={emptyOutput}>
      {runHint === 'shown' && checkShouldShowRunHint(run) && (
        <EmptyOutputHint visibility={emptyOutput} text={<RunHint />} />
      )}
    </OutputBody>
  );
}

/** Keeps the first result within the wrapped hint's space and one exported value's minimum. */
function OutputBody({emptyOutput, children}: {emptyOutput: EmptyOutput; children: ReactNode}) {
  return (
    <div className={outputSlot} {...HELD_OUTPUT}>
      {emptyOutput === 'shown' && (
        <p className={emptyOutputMeasure} aria-hidden="true">
          <RunHint />
        </p>
      )}
      <div className={outputBody}>{children}</div>
    </div>
  );
}

/** The values the run exports, less the default when the figure already shows it. */
function RunExports({
  cellName,
  run,
  figure,
  inspection,
  emptyOutput
}: {
  cellName: string;
  run: CellRun;
  figure: ReactNode | undefined;
  inspection: ValueInspection;
  emptyOutput: EmptyOutput;
}) {
  const exports = figure === undefined ? run.exports : run.exports.filter(entry => entry.name !== 'default');
  if (exports.length > 0) {
    return (
      <div role="group" aria-label="Exports">
        <span className={outputSectionLabel}>Exports</span>
        <ValueInspector
          cellName={cellName}
          run={{exports, completedRevision: run.completedRevision}}
          label={`Exports of cell ${cellName}`}
          inspection={inspection}
        />
      </div>
    );
  }
  if (emptyOutput === 'hidden' || figure !== undefined) {
    return undefined;
  }
  if (checkIsAwaitingResult(run)) {
    return <EmptyOutputHint text={run.loading?.visible} />;
  }
  // Only an output with nothing else to show says the run left nothing, and a rerun keeps saying it.
  if (!checkHasFinishedResult(run) || checkHasOtherOutput(run)) {
    return undefined;
  }
  return (
    <div role="group" aria-label="Exports">
      <EmptyOutputHint text="No exports." />
    </div>
  );
}

/** Shows an empty result's current hint without changing its reserved space. */
function EmptyOutputHint({text, visibility = 'shown'}: {text?: ReactNode; visibility?: EmptyOutput}) {
  if (visibility === 'hidden') {
    return undefined;
  }
  return <p className={outputPlaceholder}>{text}</p>;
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
  scrollMarginTop: '{sizes.cellScrollClearance}',
  _moreContrast: {borderWidth: 'control.more'},
  // The view runs edge to edge, while its controls need room beside the pane's border.
  '& figure > [data-cell-controls]': {
    boxSizing: 'border-box',
    width: 'fill',
    minWidth: 'none',
    paddingInline: 'output'
  }
});

/**
 * The container a header's parts give way by as it narrows: the name truncates to its least width,
 * then the exports badge leaves for the menu. A status that is a word stays whole at every step.
 */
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
    // The name keeps its width and the status takes what is left. A word holds its whole width, and
    // the name gives way for it. Its title holds the whole.
    flex: '1 1 0',
    minWidth: 'none',
    '[data-status-kind=word] > &': {minWidth: 'contentMax'},
    // A change mark takes the free room in front of the status, so the two sit together at the end. A
    // phone has room for one, so the mark shows the newer news for its while and the status stays for
    // screen readers.
    '[data-change-mark] ~ &': {flex: '0 1 auto', narrowDown: {srOnly: true}},
    // A phone gives a hidden cell's status room to its marker. Its errors still show in its body.
    '[data-read-hidden] ~ &': {narrowDown: {srOnly: true}},
    fontSize: 'status',
    // Every digit as wide as the next, so a count that changes keeps its width.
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

/**
 * The eye-slash of a cell read mode leaves out, after the name, so it stands still as the status
 * changes width. On a phone it holds the status's room, which a change mark takes for its short while.
 * The cell's menu still says whether it is hidden.
 */
const hiddenMarker = css({
  flex: 'none',
  display: 'inline-flex',
  color: 'text.muted',
  narrowDown: {marginInlineEnd: 'auto'},
  '[data-status-kind]:has([data-change-mark]) > &': {narrowDown: {display: 'none'}}
});

const changeMarkText = css({
  display: 'flex',
  marginInlineStart: 'auto',
  alignItems: 'center',
  flex: '0 1 auto',
  minWidth: 'none',
  fontSize: 'status',
  color: 'accent',
  whiteSpace: 'nowrap'
});

/** The words around the name, which never shrink. */
const changeMarkWord = {...HEADER_WORD, flex: 'none', whiteSpace: 'pre'} as const;

const changeMarkChanged = css(changeMarkWord, {narrowDown: {display: 'none'}});

const changeMarkBy = css(changeMarkWord, {narrowDown: {textTransform: 'capitalize'}});

const changeMarkName = css(HEADER_WORD, {
  minWidth: 'none',
  overflow: 'hidden',
  textOverflow: 'ellipsis'
});

/** On a phone, a square around its icon, as the ⋯ beside it is, and a finger's width on touch. */
const runButton = css({
  narrowDown: {width: 'control.sm', paddingInline: 'none', _pointerCoarse: {width: 'touchTarget'}}
});

/** A word a phone keeps for screen readers only, beside the icon that stands for it. */
const phoneHidden = css({narrowDown: {srOnly: true}});

/** One line that a part too wide for it wraps out of, whole, rather than being cut. */
const statusLine = {
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'flex-end',
  height: 'statusLine',
  overflow: 'hidden'
} as const;

/** A line's empty start, a line tall, so a part that wraps lands on the line below it, out of sight. */
const statusLineStart = css({height: 'statusLine'});

const statusWord = css(HEADER_WORD);

/** The whole status, which a narrow header keeps for screen readers beside the short one it draws. */
const statusFull = css({...statusLine, '@cellHeader/fullLabelsDown': {srOnly: true}});

const statusShort = css({display: 'none', '@cellHeader/fullLabelsDown': statusLine});

/** As wide as the status, so its words end where a plain status's would. */
const statusButton = css({display: 'block', width: 'fill', textAlign: 'end'});

/** Clips the editor to the cell's rounded corners. The header stays unclipped for its popovers. */
const cellBody = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr)',
  overflow: 'hidden',
  borderBottomRadius: 'cardBody',
  [SPLIT_COLUMN]: {
    '&:not([data-language="data"])': {gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 2fr)'}
  }
});

const cellSource = css({
  display: 'flex',
  flexDirection: 'column',
  minWidth: 'none',
  '& > :first-child': {flex: '1'}
});

const textBody = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'output.gap',
  minWidth: 'none',
  padding: 'output'
});

const heldProse = css(heldOutputStyles);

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
  display: 'grid',
  gridTemplateColumns: 'auto minmax(0, 1fr) auto',
  alignItems: 'baseline',
  columnGap: 'problems.column',
  color: 'text',
  // A type mismatch's message spans lines, with its detail under it.
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  _pointerCoarse: {rowGap: 'problems.coarseRow'}
});

const problemLocation = cva({
  base: {fontFamily: 'code'},
  variants: {tone: {error: {color: 'danger'}, muted: {color: 'text.muted'}}}
});

const problemCode = css({fontFamily: 'code', color: 'text.muted'});

/** A problem's fixes, on their own row under its message, wrapping as the width allows. */
const problemFixes = css({
  display: 'flex',
  flexWrap: 'wrap',
  gap: 'problems.gap',
  gridColumn: '2 / -1',
  _pointerCoarse: {rowGap: 'problems.coarseRow'}
});

const output = css({
  ...heldOutputStyles,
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

const outputBody = css({
  minWidth: 'none',
  display: 'flex',
  flexDirection: 'column',
  gap: 'output.section'
});

const outputPlaceholder = css({
  fontSize: 'note',
  height: 'calc(2em * {lineHeights.body})',
  color: 'text.muted',
  lineClamp: 2,
  overflowWrap: 'anywhere'
});

const outputSlot = css({
  ...heldOutputStyles,
  display: 'grid',
  minWidth: 'none',
  '& > *': {gridArea: '1 / 1', minWidth: 'none'}
});

const emptyOutputMeasure = css({
  fontSize: 'note',
  visibility: 'hidden',
  minHeight:
    'calc({fontSizes.caption} * {lineHeights.body} + {spacing.output.label} + {sizes.pointerTarget})',
  _pointerCoarse: {
    minHeight: 'calc({fontSizes.caption} * {lineHeights.body} + {spacing.output.label} + {sizes.touchTarget})'
  }
});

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

/*
 * Hooks.
 */

/** The header's status as it shows, with Stop's in place once a Worker's run goes on and on. */
function useShownStatus(
  status: CellStatus,
  run: CellRun,
  turn: CellTurn | undefined,
  language: CellLanguage
): ShownStatus {
  // A Stop ends the Worker a language runs in.
  const isStoppable = useIsLongRunning(run) && LANGUAGES[language].kind === 'worker';
  const settling = isStoppable ? STILL_RUNNING_STATUS : status;
  const shown = useSettledStatus(settling, run, turn);
  const isHeld = settling.tone === 'busy' && shown.tone !== 'busy';
  return {status: shown, isStoppable, busy: isHeld ? 'held' : 'shown'};
}

/** @sideEffect Settles fast reactive timings and cancels pending changes on unmount. */
function useSettledStatus(status: CellStatus, run: CellRun, turn: CellTurn | undefined): CellStatus {
  const [shown, setShown] = useState(status);
  const [settler] = useState(() => createStatusSettler<CellStatus>(setShown));
  const {text, shortText, shortKind, tone, isSilent} = status;
  const phase = computeStatusPhase(status, run, turn);
  useEffect(() => {
    settler.update({text, shortText, shortKind, tone, isSilent}, phase);
  }, [settler, text, shortText, shortKind, tone, isSilent, phase]);
  useEffect(() => settler.dispose, [settler]);
  if (phase === 'busy' || phase === 'other' || (phase === 'finished' && shown.shortKind !== 'timing')) {
    return status;
  }
  return shown;
}

/*
 * Helpers.
 */

/** Text without live expressions has no executable module, but its errors still need attention. */
function computeTextCellStatus({cell, problems, run, edits, turn, prepared}: CellViewProps): CellStatus {
  const status = computeCellStatus(problems, run, edits, 'md', turn);
  if (
    (run.status !== 'idle' && run.status !== 'finished') ||
    status.isSilent !== true ||
    status.goesTo !== undefined ||
    status.tone === 'busy'
  ) {
    return status;
  }
  const expressions =
    prepared?.source === cell.source ? prepared.expressions : listTextPlaceholders(cell.source);
  return expressions.length === 0 ? QUIET_TEXT_STATUS : status;
}

function readCellResultReason(props: CellViewProps): string | undefined {
  if (checkProblemsStopRun(props.problems)) {
    return 'Fix errors to run again';
  }
  if (props.run.resultInputs !== undefined) {
    return undefined;
  }
  return props.edits === 'edited' ? 'Code changed' : undefined;
}

function computeDataMenuActions(
  language: CellLanguage,
  dataActions: DataGridActions | undefined
): DataGridActions | 'loading' | undefined {
  if (LANGUAGES[language].kind !== 'data') {
    return undefined;
  }
  return dataActions ?? 'loading';
}

/**
 * The badge on the cell whose exports are the notebook's, once it shares a name. An empty badge read as
 * a warning on a working cell, so the cell's menu alone says the notebook exports nothing.
 */
function renderExportsMarker(exports: NotebookExports | undefined): ReactNode {
  if (exports === undefined || exports.names.length === 0) {
    return undefined;
  }
  return <NotebookExportsBadge names={exports.names} importText={exports.importText} />;
}

/** A quick rerun, or one of code edited since it ran, keeps the caption of the result it shows. */
function readRunCaption(shown: ShownStatus, run: CellRun): 'updating' | 'settled' {
  return shown.busy === 'held' || run.runningOutdated !== undefined ? 'settled' : 'updating';
}

/** Output that names its own parts, with no exports above it, needs no bare "Output" over it. */
function readCaptionWord(run: CellRun, view: ReactNode, figure: ReactNode | undefined): 'shown' | 'unseen' {
  const isBare = view === undefined && figure === undefined && run.exports.length === 0;
  return isBare && checkHasOtherOutput(run) ? 'unseen' : 'shown';
}

/** Output besides exports that the last settled run left, which shows the run did something. */
function checkHasOtherOutput(run: CellRun): boolean {
  return (
    run.logs.length > 0 || run.controls.length > 0 || run.leakedGlobals.length > 0 || run.error !== undefined
  );
}

/** A run with no known result to keep, or one loading what it needs, shows its progress in place. */
function checkIsAwaitingResult(run: CellRun): boolean {
  if (run.status !== 'running') {
    return false;
  }
  return (run.completedRevision === 0 && !run.hasRecordedResult) || run.loading?.visible !== undefined;
}

/** The last settled run finished, which a rerun keeps showing until its own end. */
function checkHasFinishedResult(run: CellRun): boolean {
  if (run.status === 'finished') {
    return true;
  }
  return run.status === 'running' && run.error === undefined && run.blockedBy === undefined;
}

/** Stops and file waits already explain why the body did not finish. */
function readOutputError(run: CellRun): string | undefined {
  if (run.error === undefined || run.stop === 'stopped' || run.waitingForFile !== undefined) {
    return undefined;
  }
  return run.error;
}

function computeStatusPhase(status: CellStatus, run: CellRun, turn: CellTurn | undefined): StatusPhase {
  if (status.tone === 'busy') {
    if (run.completedRevision === 0 && turn !== 'requested') {
      return 'opening';
    }
    if (turn !== 'requested' && run.durationMs !== undefined && run.durationMs < BUSY_DELAY_MS) {
      return 'rerun';
    }
    return 'busy';
  }
  // A finished run's settled status, a notice count as much as a timing, holds through a quick rerun.
  return run.status === 'finished' && status.tone !== 'error' ? 'finished' : 'other';
}

/** The status's press: to the cell's own first error, or to the first error of the cell it waits on. */
function computeStatusPress(status: CellStatus, props: CellViewProps): (() => void) | undefined {
  const {problems, run, onRevealProblem, onRevealCellError} = props;
  if (status.goesTo === 'first error') {
    const firstError = problems.find(problem => problem.severity === 'error');
    if (firstError === undefined || onRevealProblem === undefined) {
      return undefined;
    }
    return () => onRevealProblem(firstError);
  }
  const waitingOn = run.waitingOn;
  if (status.goesTo === 'waited-on cell' && waitingOn !== undefined && onRevealCellError !== undefined) {
    return () => onRevealCellError(waitingOn);
  }
  return undefined;
}
