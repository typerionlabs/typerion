import type {ReadPart} from '@typerionlabs/format';
import {isQueryCell, isTextCell, readLanguageKind} from '@typerionlabs/format/languages';
import type {TextMarks} from '@typerionlabs/format/notebook-text';
import {Button, TabBar} from '@typerionlabs/ui';
import {useEffect, useState} from 'react';
import type {ReactNode} from 'react';

import {ArticleProse} from '#/ArticleProse.tsx';
import {BlockerName} from '#/BlockerName.tsx';
import {CellControls} from '#/CellControls.tsx';
import {CellLanguageLabel} from '#/CellLanguageLabel.tsx';
import {checkProblemsStopRun, listReaderProblems} from '#/cellProblems.ts';
import {
  computeFigure,
  computeViewFrame,
  ConsoleLogList,
  readFigure,
  useIsLongRunning
} from '#/cellRuntimeView.tsx';
import {useCellAnchor} from '#/lib/cellAnchor.ts';
import {HELD_OUTPUT, heldOutputStyles} from '#/lib/controlAnchors.ts';
import {useCellRunWithFileWait} from '#/lib/fileWait.ts';
import {OutputBoundary} from '#/OutputBoundary.tsx';
import {OutputOverlay} from '#/OutputOverlay.tsx';
import {ReadCodeBlock} from '#/ReadCodeBlock.tsx';
import {READING_LANGUAGES} from '#/readerLanguages.ts';
import {DEFAULT_READ_PARTS} from '#/readPresentation.ts';
import type {CellRun, CellTurn} from '#/runStates.ts';
import {useCellRun, useRunValue} from '#/runStore.ts';
import type {ArticleCell, PreparedTemplate, ReaderProblem, ReaderRuntime} from '#/types/reader.ts';
import {useValueInspection} from '#/valueInspection.ts';
import type {ValueInspection} from '#/valueInspection.ts';
import {ValueInspector} from '#/ValueInspector.tsx';
import {css, cx} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const SOURCE_CONTENT = /\S/;

const SECTION_ATTRIBUTE = 'data-card-section';

/** Marks a section of a cell's card. A section is never inside another. */
const CARD_SECTION = {[SECTION_ATTRIBUTE]: ''} as const;

const SECTION = `[${SECTION_ATTRIBUTE}]`;

/*
 * Components.
 */

/**
 * One live cell, without an editing surface or author controls, as an article and Preview show it. A
 * view or a figure shows itself and none of the cell's exports, and a cell with controls shows them in
 * place of its exports, as the editor's Edit mode doesn't: an author there still sees every export.
 * A cell that isn't prose is one card: its code, its result and its controls are sections of it, in
 * that order, so a reader sees what a control changes before reaching for it.
 */
export function ReadCell({
  entry,
  prepared,
  marks,
  problems,
  runtime,
  markedLine
}: {
  readonly entry: ArticleCell;
  readonly prepared: PreparedTemplate | undefined;
  readonly marks: TextMarks;
  readonly problems: readonly ReaderProblem[];
  readonly runtime: ReaderRuntime;
  /** A linked definition's line in this cell, which shows its code even when the article hides it. */
  readonly markedLine?: number;
}) {
  const {cell, id} = entry;
  const anchor = useCellAnchor<HTMLLIElement>(cell.name);
  const {run, liveRun, turn, fileWait} = useShownRun(cell.name, runtime);
  const parts = cell.read ?? DEFAULT_READ_PARTS;
  const showsCode = parts.includes('code') || markedLine !== undefined;
  const showsOutput = checkCanShowOutput(cell, run, parts);
  const isShown = showsCode || showsOutput;
  const view = computeViewFrame(cell, run, runtime.sandboxOrigin, runtime.runtimeKey, 'loading', undefined);
  const canStop = useIsLongRunning(run) && READING_LANGUAGES[cell.language].canStopReader === true;
  const shownProblems = listReaderProblems(problems);

  return (
    <li
      {...anchor}
      className={readLayout(cell.language).cell}
      data-cell={cell.name}
      data-reader-section={isShown ? '' : undefined}
      data-reader-hidden={!showsOutput ? 'true' : undefined}
      aria-label={`Cell ${cell.name}`}
      data-reader-id={id}
    >
      {showsCode && <ReadSource cell={cell} markedLine={markedLine} />}
      <ReadProblems cellName={cell.name} problems={shownProblems} run={run} fileWait={fileWait} />
      {view !== undefined && !showsOutput && (
        <OutputBoundary cellName={cell.name} drawnFrom={[runtime.runtimeKey, cell.name]}>
          <div className={hiddenFrame} data-reader-hidden="true" aria-hidden="true" inert>
            {view}
          </div>
        </OutputBoundary>
      )}
      {showsOutput && (
        <ReadOutput
          entry={entry}
          prepared={prepared}
          marks={marks}
          run={run}
          turn={turn}
          reason={checkProblemsStopRun(problems) ? 'Fix errors to run again' : undefined}
          runtime={runtime}
          view={view}
          canStop={canStop}
          liveRun={liveRun}
        />
      )}
    </li>
  );
}

function ReadSource({
  cell,
  markedLine
}: {
  readonly cell: ArticleCell['cell'];
  readonly markedLine: number | undefined;
}) {
  return (
    <>
      <span className={readLanguage} data-read-language="" aria-hidden="true">
        <CellLanguageLabel language={cell.language} />
      </span>
      <div className={codeSection} {...CARD_SECTION}>
        <OutputBoundary cellName={cell.name} drawnFrom={[cell.source, cell.shell]}>
          {cell.shell === undefined ? (
            <ReadCodeBlock source={cell.source} language={cell.language} markedLine={markedLine} />
          ) : (
            <TabBar
              label={`Source of cell ${cell.name}`}
              defaultValue="ts"
              tabs={[
                {
                  value: 'ts',
                  label: 'TS',
                  panel: <ReadCodeBlock source={cell.source} language="ts" markedLine={markedLine} />
                },
                {
                  value: 'html',
                  label: 'HTML',
                  panel: <ReadCodeBlock source={cell.shell.html} language="html" />
                },
                {
                  value: 'css',
                  label: 'CSS',
                  panel: <ReadCodeBlock source={cell.shell.css} language="css" />
                }
              ]}
            />
          )}
        </OutputBoundary>
      </div>
    </>
  );
}

function ReadOutput({
  entry,
  prepared,
  marks,
  run,
  turn,
  reason,
  runtime,
  view,
  canStop,
  liveRun
}: {
  readonly entry: ArticleCell;
  readonly prepared: PreparedTemplate | undefined;
  readonly marks: TextMarks;
  readonly run: CellRun;
  readonly turn: CellTurn;
  readonly reason: string | undefined;
  readonly runtime: ReaderRuntime;
  readonly view: ReactNode;
  readonly canStop: boolean;
  readonly liveRun: 'pending' | 'ended';
}) {
  const {cell} = entry;
  const drawing = readFigure(run.display);
  const figure = computeFigure(
    cell,
    run,
    runtime.sandboxOrigin,
    drawing,
    {
      onQueryTable: runtime.onQueryTable,
      onRedrawChart: runtime.onRedrawChart,
      onPickRows: rowIds => runtime.onPickRows(cell.name, rowIds),
      onMatchRows: match => runtime.onMatchRows(cell.name, match),
      onControlChange: (controlId, value) => runtime.onControlChange(cell.name, controlId, value),
      onLoadFigure: runtime.onLoadFigure
    },
    undefined,
    liveRun,
    'read'
  );
  const layout = readLayout(cell.language);
  const cellControls =
    run.controls.length === 0 ? undefined : (
      <CellControls
        cellName={cell.name}
        controls={run.controls}
        onChange={(controlId, value) => runtime.onControlChange(cell.name, controlId, value)}
      />
    );
  const controls = cellControls !== undefined && (
    <div className={layout.aside} {...CARD_SECTION}>
      {cellControls}
    </div>
  );
  const showsValues = view === undefined && figure === undefined && cellControls === undefined;
  const hasOutput = checkHasReadOutput(cell.language, run, view, figure, cellControls);
  const runtimeLoad = useRunValue(runtime.runs, notebookRun => notebookRun.load);
  const inspection = useValueInspection(runtime.onInspectValue, runtimeLoad);
  return (
    <OutputOverlay
      cellName={cell.name}
      run={run}
      language={cell.language}
      prepared={prepared}
      turn={turn}
      runtimeLoad={runtimeLoad}
      reason={reason}
      hasOutput={hasOutput}
      className={layout.output}
    >
      <OutputBoundary
        cellName={cell.name}
        drawnFrom={[
          cell.source,
          prepared,
          run.text,
          run.controls,
          run.display,
          run.error,
          runtime.runtimeKey
        ]}
      >
        <ReadProse entry={entry} prepared={prepared} output={run.text} marks={marks} />
        {view !== undefined && (
          <div className={figureSection} {...CARD_SECTION}>
            {view}
          </div>
        )}
        <ReadRunResult
          cell={cell}
          run={run}
          figure={figure}
          showsValues={showsValues}
          inspection={inspection}
        />
        {controls}
      </OutputBoundary>
      <ReadRunActions cellName={cell.name} run={run} canStop={canStop} runtime={runtime} />
    </OutputOverlay>
  );
}

function ReadRunResult({
  cell,
  run,
  figure,
  showsValues,
  inspection
}: {
  readonly cell: ArticleCell['cell'];
  readonly run: CellRun;
  readonly figure: ReactNode;
  /** Whether the cell's exports show, which only a cell with no view, figure or controls does. */
  readonly showsValues: boolean;
  readonly inspection: ValueInspection;
}) {
  if (!isTextCell(cell) && run.status === 'idle' && run.completedRevision === 0) {
    return undefined;
  }
  return (
    <>
      <ReadFigure run={run}>{figure}</ReadFigure>
      {!isTextCell(cell) && showsValues && run.exports.length > 0 && (
        <div className={paddedSection} {...CARD_SECTION}>
          <ValueInspector
            cellName={cell.name}
            run={run}
            label={`Values of cell ${cell.name}`}
            inspection={inspection}
          />
        </div>
      )}
      {run.logs.length > 0 && (
        <div className={readLayout(cell.language).aside} {...CARD_SECTION}>
          <ConsoleLogList run={run} />
        </div>
      )}
    </>
  );
}

function ReadFigure({run, children}: {readonly run: CellRun; readonly children: ReactNode}) {
  if (children === undefined) {
    return undefined;
  }
  return (
    <div className={run.display?.kind === 'table' ? tableSection : figureSection} {...CARD_SECTION}>
      {children}
    </div>
  );
}

function ReadProse({
  entry,
  prepared,
  output,
  marks
}: {
  readonly entry: ArticleCell;
  readonly prepared: PreparedTemplate | undefined;
  readonly output: CellRun['text'];
  readonly marks: TextMarks;
}) {
  const {cell, id} = entry;
  if (!isTextCell(cell)) {
    return undefined;
  }
  return (
    <div className={proseArea} {...HELD_OUTPUT}>
      <ArticleProse
        source={cell.source}
        prepared={prepared}
        output={output}
        marks={marks}
        anchorPrefix={id}
      />
    </div>
  );
}

function ReadRunActions({
  cellName,
  run,
  canStop,
  runtime
}: {
  readonly cellName: string;
  readonly run: CellRun;
  readonly canStop: boolean;
  readonly runtime: ReaderRuntime;
}) {
  const [hasRunFocus, setRunFocus] = useState(false);
  // The previous error retains its pending retry, and focus retains a recovered one.
  const shouldShowRunAgain =
    hasRunFocus || run.error !== undefined || run.stop === 'stopped' || run.status === 'failed';
  if (!canStop && !shouldShowRunAgain) {
    return undefined;
  }
  return (
    <div className={actions} {...CARD_SECTION}>
      {canStop && (
        <Button
          size="sm"
          isDisabled={run.stop === 'asked'}
          onPress={() => runtime.onStopCell(cellName)}
          aria-label={`Stop cell ${cellName}`}
        >
          {run.stop === 'asked' ? 'Stopping…' : 'Stop'}
        </Button>
      )}
      {shouldShowRunAgain && (
        // Named for its words first, as Stop is, so a reader who says what they see finds it.
        <Button
          size="sm"
          isPending={run.status === 'running'}
          onFocusChange={setRunFocus}
          onPress={() => runtime.onRunCell(cellName)}
          aria-label={`Run again cell ${cellName}`}
        >
          Run again
        </Button>
      )}
    </div>
  );
}

function ReadProblems({
  cellName,
  problems,
  run,
  fileWait
}: {
  readonly cellName: string;
  readonly problems: readonly ReaderProblem[];
  readonly run: CellRun;
  /** The line the cell shows in place of its error while an empty file input holds it. */
  readonly fileWait: string | undefined;
}) {
  return (
    <>
      {problems.length > 0 && (
        <ul className={problemList} aria-label="Cell problems" {...CARD_SECTION}>
          {problems.map(problem => (
            <li key={`${problem.from}:${problem.code}:${problem.message}`}>
              {problem.line}:{problem.column} {problem.message}
            </li>
          ))}
        </ul>
      )}
      <ReadRunNotice cellName={cellName} run={run} fileWait={fileWait} />
    </>
  );
}

function ReadRunNotice({
  cellName,
  run,
  fileWait
}: {
  readonly cellName: string;
  readonly run: CellRun;
  readonly fileWait: string | undefined;
}) {
  if (fileWait !== undefined) {
    return (
      <p className={notice} role="status" {...CARD_SECTION}>
        {fileWait}
      </p>
    );
  }
  return (
    <>
      {run.status === 'skipped' && (
        <p className={notice} {...CARD_SECTION}>
          Skipped because <BlockerName blockedBy={run.blockedBy} /> did not finish.
        </p>
      )}
      {run.stop === 'stopped' ? (
        <p className={notice} role="status" {...CARD_SECTION}>
          Stopped.
        </p>
      ) : (
        run.error !== undefined && (
          // A named group, not an alert: the notebook speaks a failure once, naming its cell, when someone
          // set it off, and a reader who browses here hears whose error this is.
          <pre className={errorText} role="group" aria-label={`Error of cell ${cellName}`} {...CARD_SECTION}>
            {run.error}
          </pre>
        )
      )}
    </>
  );
}

/*
 * Styles.
 */

const sectionCard = {
  backgroundColor: 'surface',
  borderWidth: 'control',
  borderStyle: 'solid',
  borderColor: 'border',
  borderRadius: 'card',
  _moreContrast: {borderWidth: 'control.more'}
} as const;

const HAIRLINE = {
  borderTopWidth: 'control',
  borderTopStyle: 'solid',
  borderTopColor: 'border',
  _moreContrast: {borderTopWidth: 'control.more'}
} as const;

const cellSection = css({
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  gap: 'reader.partGap',
  minWidth: 'none',
  scrollMarginTop: '{sizes.cellScrollClearance}',
  '&:has(> [data-read-language])': {
    marginBlockStart: 'notebook.cells',
    scrollMarginTop: 'calc({sizes.cellScrollClearance} + {spacing.notebook.cells})'
  },
  '&:not([data-reader-section])': {display: 'contents'}
});

/**
 * A cell with a section to show is one card in the code column, its sections divided by hairlines. A
 * section after another, in the card or in its output, draws the line above it, so the first draws
 * none. The card doesn't clip, so a result's state can hang above it.
 */
const cellCard = css({
  '&:has([data-card-section])': {
    ...sectionCard,
    gap: 'none',
    width: 'fill',
    maxWidth: 'splitColumn',
    marginInline: 'auto'
  },
  [`& :is(${SECTION} ~ ${SECTION}, ${SECTION} ~ * ${SECTION})`]: HAIRLINE
});

/** The chip overlaps the frame's top border so its square feet join the same outline. */
const readLanguage = css({
  position: 'absolute',
  top: 'none',
  left: 'output',
  display: 'flex',
  zIndex: 'lifted',
  transform: 'translateY(-100%)',
  '& > abbr': {
    marginRight: 'none',
    borderWidth: 'control',
    borderStyle: 'solid',
    borderColor: 'border',
    borderBottomWidth: 'none',
    borderBottomRadius: 'none',
    _moreContrast: {borderWidth: 'control.more', borderBottomWidth: 'none'}
  }
});

/** The code's own background, inside the card's top corners, and its bottom ones when it ends the card. */
const codeSection = css({
  overflow: 'hidden',
  backgroundColor: 'code.bg',
  borderTopRadius: 'cardBody',
  '&:last-child': {borderBottomRadius: 'cardBody'}
});

/** A section whose content starts at the card's padding, as the code's text does. */
const paddedSection = css({padding: 'output', minWidth: 'none'});

/**
 * A figure runs edge to edge in the card, its frame stretched to the card's inner width. Text under its
 * frame, such as its data or a view's caption, sits at the card's padding, with the padding below it.
 */
const figureSection = css({
  display: 'flex',
  flexDirection: 'column',
  gap: 'output.gap',
  paddingInline: 'output',
  minWidth: 'none',
  '&:has(> :not(figure, style), > figure > figcaption)': {
    paddingBlockEnd: 'output'
  }
});

/**
 * A table starts at the card's padding, as wide as its columns, and grows to the card's width when it
 * needs it, scrolling inside its own box past that.
 */
const tableSection = css({
  display: 'flex',
  padding: 'output',
  minWidth: 'none',
  '& > *': {width: 'contentFit', maxWidth: 'fill'}
});

const outputArea = css({
  ...heldOutputStyles,
  display: 'flex',
  flexDirection: 'column',
  minWidth: 'none'
});

const proseOutput = css({
  ...heldOutputStyles,
  width: 'fill',
  maxWidth: 'splitColumn',
  marginInline: 'auto',
  minWidth: 'none',
  display: 'flex',
  flexDirection: 'column',
  gap: 'reader.partGap',
  // Where prose and a card share the column, prose starts where the card's content does, past its border.
  paddingInline: 'calc({spacing.output} + {borderWidths.control})',
  _moreContrast: {
    paddingInline: 'calc({spacing.output} + {borderWidths.control.more})'
  }
});

const proseArea = css({
  ...heldOutputStyles,
  width: 'fill',
  maxWidth: 'readableColumn',
  marginInline: 'auto'
});

/** Prose's controls and log, as wide as the prose and centred under it, in a card of their own. */
const proseControls = css(sectionCard, {
  width: 'fill',
  maxWidth: 'readableColumn',
  marginInline: 'auto',
  padding: 'output'
});

const hiddenFrame = css({srOnly: true, pointerEvents: 'none'});
const actions = css({display: 'flex', gap: 'cell.gap', padding: 'output'});
const problemList = css({
  padding: 'output',
  fontSize: 'note',
  color: 'danger',
  overflowWrap: 'anywhere'
});
const notice = css({padding: 'output', fontSize: 'note', color: 'warning'});
/** Its toned edge sits in its padding, so its text keeps the card's left edge. */
const errorText = css({
  padding: 'output',
  paddingInlineStart: 'calc({spacing.output} - {borderWidths.tonedEdge})',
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

/**
 * A cell's run as a reader sees it, beside whether its live run ended without finishing.
 * @sideEffect Asks the runtime to run the cell once an input it skipped behind finishes.
 */
function useShownRun(cellName: string, runtime: ReaderRuntime) {
  const {run: liveRun, turn, fileWait} = useCellRunWithFileWait(runtime.runs, cellName);
  const blocker = useCellRun(runtime.runs, liveRun.blockedBy ?? cellName);
  useRunAfterBlocker(cellName, liveRun, blocker, runtime);
  return {
    run: computeShownRun(liveRun, liveRun.blockedBy === undefined ? undefined : blocker),
    liveRun:
      liveRun.status === 'failed' || liveRun.status === 'skipped' ? ('ended' as const) : ('pending' as const),
    turn,
    fileWait
  };
}

/**
 * A cell skipped while its input was still running live asks to run again once that input finishes, so
 * it never waits on an input that already finished.
 * @sideEffect Asks the runtime to run the cell.
 */
function useRunAfterBlocker(cellName: string, run: CellRun, blocker: CellRun, runtime: ReaderRuntime): void {
  const isStale =
    run.status === 'skipped' &&
    run.blockedBy !== undefined &&
    blocker.status === 'finished' &&
    !blocker.hasRecordedResult;
  const blockerRevision = blocker.completedRevision;
  const {onRunCell} = runtime;
  useEffect(() => {
    if (isStale) {
      onRunCell(cellName);
    }
  }, [isStale, blockerRevision, cellName, onRunCell]);
}

/*
 * Helpers.
 */

/**
 * What a reader sees of a run that skipped because an input with a recorded result has not finished
 * live: the cell's own recorded result, or else the pending form while that input runs and its failure
 * once it fails. Such an input's recorded result is there to read, so the cell is never called skipped.
 */
function computeShownRun(run: CellRun, blocker: CellRun | undefined): CellRun {
  if (run.status !== 'skipped' || blocker === undefined || !blocker.hasRecordedResult) {
    return run;
  }
  if (run.hasRecordedResult) {
    return {...run, status: 'finished', blockedBy: undefined};
  }
  if (blocker.status === 'failed' && blocker.error !== undefined) {
    return {...run, status: 'failed', blockedBy: undefined, error: blocker.error};
  }
  return {...run, status: 'running', blockedBy: undefined};
}

/**
 * A cell's classes: a card for code, and prose for a text cell, which has no card, so its controls and
 * log draw one of their own.
 */
function readLayout(language: ArticleCell['cell']['language']): {
  readonly cell: string;
  readonly output: string;
  readonly aside: string;
} {
  if (readLanguageKind(language) === 'text') {
    return {cell: cellSection, output: proseOutput, aside: proseControls};
  }
  return {
    cell: cx(cellSection, cellCard),
    output: outputArea,
    aside: paddedSection
  };
}

function checkHasReadOutput(
  language: ArticleCell['cell']['language'],
  run: CellRun,
  view: ReactNode,
  figure: ReactNode,
  controls: ReactNode
): boolean {
  if (readLanguageKind(language) === 'text' || view !== undefined || controls !== undefined) {
    return true;
  }
  if (run.status === 'idle' && run.completedRevision === 0) {
    return false;
  }
  return figure !== undefined || run.logs.length > 0 || run.exports.length > 0;
}

/** A blank query shares `rows` for imports. An earlier result stays until its replacement runs. */
function checkCanShowOutput(cell: ArticleCell['cell'], run: CellRun, parts: readonly ReadPart[]): boolean {
  if (!parts.includes('output')) {
    return false;
  }
  return !isQueryCell(cell) || SOURCE_CONTENT.test(cell.source) || run.outdated !== undefined;
}
