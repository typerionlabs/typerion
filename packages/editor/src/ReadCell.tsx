import {Button, TabBar} from '@typerionlabs/ui';
import type {ReactNode} from 'react';

import {BlockerName} from '#/BlockerName.tsx';
import {CellControls} from '#/CellControls.tsx';
import type {CellProblem} from '#/cellProblems.ts';
import {
  computeFigure,
  computeViewFrame,
  ConsoleLogList,
  readFigure,
  useIsLongRunning
} from '#/cellRuntimeView.tsx';
import {OutputBoundary} from '#/OutputBoundary.tsx';
import {ReadCodeBlock} from '#/ReadCodeBlock.tsx';
import {DEFAULT_READ_PARTS} from '#/readPresentation.ts';
import type {CellRun} from '#/runStates.ts';
import {useCellRun} from '#/runStore.ts';
import {TextProse} from '#/TextProse.tsx';
import type {PreparedTextTemplate, TextMarks} from '#/textTemplate.ts';
import type {ArticleCell, ReaderRuntime} from '#/types/reader.ts';
import {css} from '#styled-system/css/index.js';

/** One live cell, without an editing surface or author controls. */
export function ReadCell({
  entry,
  prepared,
  marks,
  problems,
  runtime
}: {
  readonly entry: ArticleCell;
  readonly prepared: PreparedTextTemplate | undefined;
  readonly marks: TextMarks;
  readonly problems: readonly CellProblem[];
  readonly runtime: ReaderRuntime;
}) {
  const {cell, id} = entry;
  const run = useCellRun(runtime.runs, cell.name);
  const parts = cell.read ?? DEFAULT_READ_PARTS;
  const showsCode = parts.includes('code');
  const showsOutput = parts.includes('output');
  const isShown = showsCode || showsOutput;
  const renderView = computeViewFrame(cell, run, runtime.sandboxOrigin, runtime.runtimeKey, 'loading');
  const canStop = useIsLongRunning(run) && cell.language === 'py';

  return (
    <li
      className={cellSection}
      data-cell={cell.name}
      data-reader-section={isShown ? '' : undefined}
      data-reader-hidden={!showsOutput ? 'true' : undefined}
      aria-label={`Cell ${cell.name}`}
      data-reader-id={id}
    >
      {showsCode && <ReadSource cell={cell} />}
      <ReadProblems problems={problems} run={run} />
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
          runtime={runtime}
          renderView={renderView}
          canStop={canStop}
        />
      )}
    </li>
  );
}

function ReadSource({cell}: {readonly cell: ArticleCell['cell']}) {
  return (
    <div className={codeArea}>
      <OutputBoundary cellName={cell.name} drawnFrom={[cell.source, cell.shell]}>
        {cell.shell === undefined ? (
          <ReadCodeBlock source={cell.source} language={cell.language} />
        ) : (
          <TabBar
            label={`Source of cell ${cell.name}`}
            defaultValue="ts"
            tabs={[
              {
                value: 'ts',
                label: 'TS',
                panel: <ReadCodeBlock source={cell.source} language="ts" />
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
  );
}

function ReadOutput({
  entry,
  prepared,
  marks,
  run,
  runtime,
  renderView,
  canStop
}: {
  readonly entry: ArticleCell;
  readonly prepared: PreparedTextTemplate | undefined;
  readonly marks: TextMarks;
  readonly run: CellRun;
  readonly runtime: ReaderRuntime;
  readonly renderView: ((controls: ReactNode) => ReactNode) | undefined;
  readonly canStop: boolean;
}) {
  const {cell} = entry;
  const figure = computeFigure(cell.name, run, runtime.sandboxOrigin, readFigure(run.display), {
    onQueryTable: runtime.onQueryTable,
    onPickRows: rowIds => runtime.onPickRows(cell.name, rowIds),
    onMatchRows: match => runtime.onMatchRows(cell.name, match),
    onControlChange: (controlId, value) => runtime.onControlChange(cell.name, controlId, value)
  });
  const controls =
    run.controls.length === 0 ? undefined : (
      <CellControls
        cellName={cell.name}
        controls={run.controls}
        onChange={(controlId, value) => runtime.onControlChange(cell.name, controlId, value)}
      />
    );
  return (
    <div className={outputArea}>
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
        {renderView === undefined && controls}
        {renderView?.(controls)}
        <ReadRunResult cell={cell} run={run} figure={figure} />
      </OutputBoundary>
      <ReadRunActions cellName={cell.name} run={run} canStop={canStop} runtime={runtime} />
    </div>
  );
}

function ReadRunResult({
  cell,
  run,
  figure
}: {
  readonly cell: ArticleCell['cell'];
  readonly run: CellRun;
  readonly figure: ReactNode;
}) {
  if (cell.language !== 'md' && (run.status === 'idle' || run.status === 'skipped')) {
    return undefined;
  }
  return (
    <>
      {figure}
      {cell.language !== 'md' && (
        <ReadValues run={run} hasFigure={figure !== undefined} cellName={cell.name} />
      )}
      {run.logs.length > 0 && <ConsoleLogList run={run} />}
    </>
  );
}

function ReadProse({
  entry,
  prepared,
  output,
  marks
}: {
  readonly entry: ArticleCell;
  readonly prepared: PreparedTextTemplate | undefined;
  readonly output: CellRun['text'];
  readonly marks: TextMarks;
}) {
  const {cell, id} = entry;
  if (cell.language !== 'md') {
    return undefined;
  }
  return (
    <div className={proseArea}>
      <TextProse
        source={cell.source}
        prepared={prepared}
        output={output}
        marks={marks}
        anchorPrefix={id}
        mode="article"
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
  const canRunAgain = run.stop === 'stopped' || run.status === 'failed';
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
        <Button size="sm" onPress={() => runtime.onRunCell(cellName)} aria-label={`Run cell ${cellName}`}>
          Run again
        </Button>
      )}
    </div>
  );
}

function ReadProblems({problems, run}: {readonly problems: readonly CellProblem[]; readonly run: CellRun}) {
  return (
    <>
      {problems.length > 0 && (
        <ul className={problemList} aria-label="Cell problems">
          {problems.map(problem => (
            <li key={`${problem.from}:${problem.code}:${problem.message}`}>
              {problem.line}:{problem.column} {problem.message}
            </li>
          ))}
        </ul>
      )}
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
          <pre className={errorText} role="alert">
            {run.error}
          </pre>
        )
      )}
    </>
  );
}

function ReadValues({
  run,
  hasFigure,
  cellName
}: {
  readonly run: CellRun;
  readonly hasFigure: boolean;
  readonly cellName: string;
}) {
  const values = hasFigure ? run.exports.filter(entry => entry.name !== 'default') : run.exports;
  if (values.length === 0) {
    return undefined;
  }
  return (
    <dl className={valuesList} aria-label={`Values of cell ${cellName}`}>
      {values.map(entry => (
        <div className={valueRow} key={entry.name}>
          <dt className={valueName}>{entry.name}</dt>
          <dd>{entry.preview}</dd>
        </div>
      ))}
    </dl>
  );
}

const cellSection = css({
  position: 'relative',
  display: 'flex',
  flexDirection: 'column',
  gap: 'output.section',
  minWidth: 'none',
  '&:not([data-reader-section])': {display: 'contents'}
});
const codeArea = css({
  width: 'fill',
  maxWidth: 'splitColumn',
  marginInline: 'auto',
  minWidth: 'none',
  paddingInline: 'output'
});
const outputArea = css({
  width: 'fill',
  maxWidth: 'splitColumn',
  marginInline: 'auto',
  display: 'flex',
  flexDirection: 'column',
  gap: 'output.section',
  minWidth: 'none',
  paddingInline: 'output'
});
const proseArea = css({width: 'fill', maxWidth: 'readableColumn', marginInline: 'auto'});
const hiddenFrame = css({srOnly: true, pointerEvents: 'none'});
const actions = css({display: 'flex', gap: 'cell.gap'});
const problemList = css({paddingInline: 'output', fontSize: 'note', color: 'danger'});
const notice = css({paddingInline: 'output', fontSize: 'note', color: 'warning'});
const errorText = css({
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
const valuesList = css({minWidth: 'none', fontFamily: 'code', fontSize: 'log', lineHeight: 'body'});
const valueRow = css({
  display: 'flex',
  alignItems: 'baseline',
  gap: 'valueRow.gap',
  overflowWrap: 'anywhere'
});
const valueName = css({
  flexShrink: '0',
  color: 'syntax.type',
  _after: {content: "' ='", color: 'text.muted'}
});
