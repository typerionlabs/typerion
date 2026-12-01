import type {ReadPart} from '@typerionlabs/format';
import type {TextMarks} from '@typerionlabs/format/notebook-text';
import {Button, TabBar} from '@typerionlabs/ui';
import {lazy, Suspense} from 'react';
import type {ReactNode} from 'react';

import {ArticleProse} from '#/ArticleProse.tsx';
import {BlockerName} from '#/BlockerName.tsx';
import {CellControls} from '#/CellControls.tsx';
import {checkProblemsStopRun} from '#/cellProblems.ts';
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
import {DEFAULT_READ_PARTS} from '#/readPresentation.ts';
import type {CellRun, CellTurn} from '#/runStates.ts';
import {useRunValue} from '#/runStore.ts';
import type {ArticleCell, PreparedTemplate, ReaderProblem, ReaderRuntime} from '#/types/reader.ts';
import {useValueInspection} from '#/valueInspection.ts';
import type {ValueInspection} from '#/valueInspection.ts';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

const SOURCE_CONTENT = /\S/;

const ValueInspector = lazy(() =>
  import('#/ValueInspector.tsx').then(module => ({default: module.ValueInspector}))
);

/*
 * Components.
 */

/**
 * One live cell, without an editing surface or author controls, as an article and Preview show it. A
 * view or a figure shows itself and none of the cell's exports, and a cell with controls shows them in
 * place of its exports, as the editor's Edit mode doesn't: an author there still sees every export.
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
  const {run, turn, fileWait} = useCellRunWithFileWait(runtime.runs, cell.name);
  const parts = cell.read ?? DEFAULT_READ_PARTS;
  const showsCode = parts.includes('code') || markedLine !== undefined;
  const showsOutput = checkCanShowOutput(cell, run, parts);
  const isShown = showsCode || showsOutput;
  const renderView = computeViewFrame(cell, run, runtime.sandboxOrigin, runtime.runtimeKey, 'loading');
  const canStop = useIsLongRunning(run) && cell.language === 'py';

  return (
    <li
      {...anchor}
      className={cellSection}
      data-cell={cell.name}
      data-reader-section={isShown ? '' : undefined}
      data-reader-hidden={!showsOutput ? 'true' : undefined}
      aria-label={`Cell ${cell.name}`}
      data-reader-id={id}
    >
      {showsCode && <ReadSource cell={cell} markedLine={markedLine} />}
      <ReadProblems cellName={cell.name} problems={problems} run={run} fileWait={fileWait} />
      {renderView !== undefined && !showsOutput && (
        <OutputBoundary cellName={cell.name} drawnFrom={[runtime.runtimeKey, cell.name]}>
          <div className={hiddenFrame} data-reader-hidden="true" aria-hidden="true" inert>
            {renderView(undefined)}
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
          renderView={renderView}
          canStop={canStop}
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
    <div className={codeArea}>
      <div className={codeCard}>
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
    </div>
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
  renderView,
  canStop
}: {
  readonly entry: ArticleCell;
  readonly prepared: PreparedTemplate | undefined;
  readonly marks: TextMarks;
  readonly run: CellRun;
  readonly turn: CellTurn;
  readonly reason: string | undefined;
  readonly runtime: ReaderRuntime;
  readonly renderView: ((controls: ReactNode) => ReactNode) | undefined;
  readonly canStop: boolean;
}) {
  const {cell} = entry;
  const drawing = readFigure(run.display);
  const figure = computeFigure(cell, run, runtime.sandboxOrigin, drawing, {
    onQueryTable: runtime.onQueryTable,
    onRedrawChart: runtime.onRedrawChart,
    onPickRows: rowIds => runtime.onPickRows(cell.name, rowIds),
    onMatchRows: match => runtime.onMatchRows(cell.name, match),
    onControlChange: (controlId, value) => runtime.onControlChange(cell.name, controlId, value),
    onLoadFigure: runtime.onLoadFigure
  });
  const cellControls =
    run.controls.length === 0 ? undefined : (
      <div className={controlsCard}>
        <CellControls
          cellName={cell.name}
          controls={run.controls}
          onChange={(controlId, value) => runtime.onControlChange(cell.name, controlId, value)}
        />
      </div>
    );
  const controlsWidth = drawing === undefined ? 'prose' : 'figure';
  const controls = cellControls !== undefined && renderView === undefined && (
    <div className={controlsArea} data-width={controlsWidth}>
      {cellControls}
    </div>
  );
  const showsValues = renderView === undefined && figure === undefined && cellControls === undefined;
  const hasOutput = checkHasReadOutput(cell.language, run, renderView, figure, cellControls);
  const inspection = useValueInspection(
    runtime.onInspectValue,
    useRunValue(runtime.runs, notebookRun => notebookRun.load)
  );
  return (
    <OutputOverlay
      cellName={cell.name}
      run={run}
      language={cell.language}
      prepared={prepared}
      turn={turn}
      reason={reason}
      hasOutput={hasOutput}
      className={outputArea}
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
        {controls}
        {renderView?.(cellControls)}
        <ReadRunResult
          cell={cell}
          run={run}
          figure={figure}
          showsValues={showsValues}
          inspection={inspection}
        />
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
  if (cell.language !== 'md' && run.status === 'idle' && run.completedRevision === 0) {
    return undefined;
  }
  return (
    <>
      <ReadFigure run={run}>{figure}</ReadFigure>
      {cell.language !== 'md' && showsValues && run.exports.length > 0 && (
        <div className={paddedCard}>
          <Suspense>
            <ValueInspector
              cellName={cell.name}
              run={run}
              label={`Values of cell ${cell.name}`}
              inspection={inspection}
            />
          </Suspense>
        </div>
      )}
      {run.logs.length > 0 && (
        <div className={paddedCard}>
          <ConsoleLogList run={run} />
        </div>
      )}
    </>
  );
}

function ReadFigure({run, children}: {readonly run: CellRun; readonly children: ReactNode}) {
  if (run.display?.kind === 'table') {
    return <div className={tableArea}>{children}</div>;
  }
  return children;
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
  if (cell.language !== 'md') {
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
  const canRunAgain =
    run.stop === 'stopped' || run.status === 'failed' || (run.status === 'idle' && run.error !== undefined);
  if (!canStop && !canRunAgain) {
    return undefined;
  }
  return (
    <div className={actions}>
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
      {canRunAgain && (
        // Named for its words first, as Stop is, so a reader who says what they see finds it.
        <Button
          size="sm"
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
        <ul className={`${codeArea} ${problemList}`} aria-label="Cell problems">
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
      <p className={notice} role="status">
        {fileWait}
      </p>
    );
  }
  return (
    <>
      {run.status === 'skipped' && (
        <p className={notice}>
          Skipped because <BlockerName blockedBy={run.blockedBy} /> did not finish.
        </p>
      )}
      {run.stop === 'stopped' ? (
        <p className={notice} role="status">
          Stopped.
        </p>
      ) : (
        run.error !== undefined && (
          // A named group, not an alert: the notebook speaks a failure once, naming its cell, when someone
          // set it off, and a reader who browses here hears whose error this is.
          <pre className={errorText} role="group" aria-label={`Error of cell ${cellName}`}>
            {run.error}
          </pre>
        )
      )}
    </>
  );
}

const sectionCard = {
  backgroundColor: 'surface',
  borderWidth: 'control',
  borderStyle: 'solid',
  borderColor: 'border',
  borderRadius: 'card',
  _moreContrast: {borderWidth: 'control.more'}
} as const;

/** Every non-prose cell section uses the code column's outer edges. */
const cellColumn = {
  width: 'fill',
  maxWidth: 'splitColumn',
  marginInline: 'auto',
  minWidth: 'none'
} as const;

const codeCard = css(sectionCard, {overflow: 'hidden', backgroundColor: 'code.bg'});
// Cards share figures' outer edges. Padding belongs inside each card, not beside its border.
const paddedCard = css(sectionCard, {padding: 'output', marginInline: '-output'});
const controlsCard = css(sectionCard, {padding: 'output'});

/** Small tables start at the prose edge. Wider tables grow equally into the visual column's gutters. */
const tableArea = css({
  display: 'flex',
  justifyContent: 'center',
  minWidth: 'none',
  '& > *': {
    width: 'contentFit',
    minWidth: 'min({sizes.fill}, {sizes.readableColumn})',
    maxWidth: 'fill'
  }
});

const cellSection = css({
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  gap: 'reader.partGap',
  minWidth: 'none',
  scrollMarginTop: '{sizes.cellScrollClearance}',
  '&:not([data-reader-section])': {display: 'contents'},
  // An inset edge keeps the card and frame at the recorded dimensions.
  '& [data-output-card]': {
    backgroundColor: 'surface',
    borderRadius: 'card',
    overflow: 'hidden',
    outlineWidth: 'control',
    outlineStyle: 'solid',
    outlineColor: 'border',
    outlineOffset: 'calc(-1 * {borderWidths.control})',
    _moreContrast: {
      outlineWidth: 'control.more',
      outlineOffset: 'calc(-1 * {borderWidths.control.more})'
    }
  }
});
const codeArea = css(cellColumn);
const outputArea = css({
  ...heldOutputStyles,
  ...cellColumn,
  display: 'flex',
  flexDirection: 'column',
  gap: 'reader.partGap',
  paddingInline: 'output'
});
const proseArea = css({
  ...heldOutputStyles,
  width: 'fill',
  maxWidth: 'readableColumn',
  marginInline: 'auto'
});
/** As wide as the prose, or as the figure the controls drive, and centred under either. */
const controlsArea = css({
  width: 'fill',
  maxWidth: 'readableColumn',
  marginInline: 'auto',
  '&[data-width=figure]': {
    maxWidth: 'splitColumn',
    '@article/split': {width: 'auto', marginInline: '-output'}
  }
});
const hiddenFrame = css({srOnly: true, pointerEvents: 'none'});
const actions = css({display: 'flex', gap: 'cell.gap'});
const problemList = css({
  paddingInline: 'output',
  fontSize: 'note',
  color: 'danger',
  overflowWrap: 'anywhere'
});
const notice = css(cellColumn, {paddingInline: 'output', fontSize: 'note', color: 'warning'});
const errorText = css({
  ...cellColumn,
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
 * Helpers.
 */

function checkHasReadOutput(
  language: ArticleCell['cell']['language'],
  run: CellRun,
  renderView: ((controls: ReactNode) => ReactNode) | undefined,
  figure: ReactNode,
  controls: ReactNode
): boolean {
  if (language === 'md' || renderView !== undefined || controls !== undefined) {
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
  return cell.language !== 'sql' || SOURCE_CONTENT.test(cell.source) || run.outdated !== undefined;
}
