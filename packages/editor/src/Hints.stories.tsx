import type {Meta, StoryObj} from '@storybook/react-vite';
import type {CompileProblem} from '@typerionlabs/compiler';
import {createNotebookChecker} from '@typerionlabs/compiler/browser';
import {readNotebookFile} from '@typerionlabs/format';
import type {Cell, Notebook} from '@typerionlabs/format';
import {describeMissingHtmlView} from '@typerionlabs/format/cells';
import type {DataSettings} from '@typerionlabs/format/data';
import {readDataTable} from '@typerionlabs/format/data';
import type {RuntimeLoad} from '@typerionlabs/runtime';
import {Button} from '@typerionlabs/ui';
import {useEffect, useState} from 'react';
import {Provider} from 'react-redux';
import {within} from 'storybook/test';

import {CellEditor} from '#/CellEditor.tsx';
import {computeCellProblems} from '#/cellProblems.ts';
import {CellView} from '#/CellView.tsx';
import {DataGrid} from '#/DataGrid.tsx';
import {EditorKeyboardHint} from '#/EditorKeyboardHint.tsx';
import {IDLE_AUTHORING, IDLE_LINKS} from '#/fixableCell.fixture.tsx';
import {CAPTURED_HINTS} from '#/hintExamples.fixture.ts';
import {planFix} from '#/problemFixes.ts';
import {IDLE_RUN} from '#/runStates.ts';
import type {CellRun} from '#/runStates.ts';
import {ReadyRuntime} from '#/runtimeLoad.fixture.tsx';
import {createEditorStore} from '#/state/store.ts';
import type {CellEditorLinks, CellSourceView} from '#/types/source.ts';
import {ValueInspector} from '#/ValueInspector.tsx';
import {css} from '#styled-system/css/index.js';

/*
 * Constants.
 */

/** Every diagnostic here comes from the live checker, including its actual fix edits. */
const EXAMPLES = readExamples(`---
typerion: 1
title: Hints
---
\`\`\`ts {#settings}
export const count = 2;
const secret = 3;
\`\`\`
\`\`\`ts {#observable-slider}
import {slider} from 'typerion:input';
export const multiplier = slider([0, 3], {value: 1, step: 0.1, label: 'Multiplier'});
\`\`\`
\`\`\`ts {#slider-bounds}
import {slider} from 'typerion:input';
export const amount = slider(0, 100);
\`\`\`
\`\`\`ts {#missing-import}
export const doubled = count * 2;
\`\`\`
\`\`\`ts {#private-name}
import {secret} from 'cell:settings';
export const total = secret;
\`\`\`
\`\`\`ts {#observable-viewof}
viewof observableValue = 1;
\`\`\`
\`\`\`ts {#missing-html}
import {view} from 'typerion:view';
view.append(document.createElement('div'));
\`\`\`
\`\`\`ts {#canvas-html}
import {canvas} from 'typerion:view';
canvas(() => {});
\`\`\`
\`\`\`ts {#registry-prefix}
import {sum} from 'npm:d3-array';
export const total = sum([1, 2]);
\`\`\`
\`\`\`ts {#node-import}
import fs from 'node:fs';
export const data = fs;
\`\`\`
\`\`\`ts {#jsr-import}
import * as stats from 'jsr:stats';
export const data = stats;
\`\`\`
\`\`\`ts {#url-import}
import * as stats from 'https://example.com/stats.js';
export const data = stats;
\`\`\`
\`\`\`py {#python-settings}
import math as maths
hidden = 2
__all__ = ['maths']
\`\`\`
\`\`\`py {#python-import}
result = maths.sqrt(4)
\`\`\`
\`\`\`py {#python-share}
from cell.python_settings import hidden
\`\`\`
\`\`\`py {#python-magic}
%matplotlib inline
import math
\`\`\`
\`\`\`py {#python-syntax}
if True
    pass
\`\`\`
\`\`\`py {#python-qualify}
from math import pi
result = math.sqrt(pi)
\`\`\`
\`\`\`py {#python-name-fixes}
import math
result = sqrt(4)
\`\`\`
\`\`\`py {#python-dynamic}
hidden = 3
__all__ = list(['hidden'])
\`\`\`
\`\`\`py {#python-dynamic-import}
from cell.python_dynamic import hidden
\`\`\`
\`\`\`ts {#typescript-functions}
export function double(value: number) { return value * 2; }
\`\`\`
\`\`\`py {#python-code-import}
from cell.typescript_functions import double
\`\`\`
\`\`\`r {#r-code-import}
cell.typescript_functions::double
\`\`\`
\`\`\`py {#python-functions}
def scale(value):
    return value * 2
__all__ = ['scale']
\`\`\`
\`\`\`ts {#python-code-in-typescript}
import {scale} from 'cell:python-functions';
export const result = scale(2);
\`\`\`
\`\`\`r {#r-functions}
#' @export
fit <- function(value) value * 2
\`\`\`
\`\`\`ts {#r-code-in-typescript}
import {fit} from 'cell:r-functions';
export const result = fit(2);
\`\`\`
\`\`\`r {#r-settings}
#' @export
count <- 2
hidden <- 3
\`\`\`
\`\`\`r {#r-share}
cell.r_settings::hidden
\`\`\`
\`\`\`csv {#observations}
name,count
A,2
\`\`\`
\`\`\`sql {#sql-name}
select * from cell.observatons
\`\`\`
\`\`\`sql {#sql-value}
select * from cell.settings
\`\`\`
\`\`\`sql {#sql-export}
select * from cell.settings.coun
\`\`\`
\`\`\`sql {#sql-not-table}
select * from cell.settings.count
\`\`\`
\`\`\`sql {#sql-parameter}
select $cell.observations
\`\`\`
\`\`\`sql {#sql-missing-value}
select $cell.settings
\`\`\`
\`\`\`sql {#sql-table-name}
select * from cell.
\`\`\`
\`\`\`sql {#sql-table-value}
select * from cell.observations.rows
\`\`\`

<!-- cell prose-import -->
The count is \${count}.

<!-- cell prose-formula -->
A formula $\\notacommand{1}$.

\`\`\`ts {#forward-import}
import {answer} from 'cell:later';
export const result = answer;
\`\`\`
\`\`\`ts {#later}
export const answer = 42;
\`\`\`
`);

const OUTPUT_EXAMPLES: readonly {
  readonly cell: Pick<Cell, 'name' | 'language' | 'source'>;
  readonly run: CellRun;
}[] = [
  {
    cell: {
      name: 'page-element',
      language: 'ts',
      source: "export const chart = document.createElement('svg');"
    },
    run: {
      ...IDLE_RUN,
      status: 'finished',
      completedRevision: 1,
      exports: [{name: 'chart', preview: '<svg>', isPageElement: true}]
    }
  },
  {
    cell: {name: 'python-last-value', language: 'py', source: 'sum([1, 2, 3])'},
    run: {
      ...IDLE_RUN,
      status: 'finished',
      logs: [
        {
          level: 'warn',
          text: 'This value was not shown: use `print(sum([1, 2, 3]))` to print it, or assign it to a name and add that name to `__all__` to share it.'
        }
      ]
    }
  },
  {
    cell: {name: 'python-data-frame', language: 'py', source: 'df.head()'},
    run: {
      ...IDLE_RUN,
      status: 'finished',
      logs: [
        {
          level: 'warn',
          text: 'This data frame was not shown: import table with `from typerion.view import table` and call `table(df.head())`.'
        }
      ]
    }
  },
  {
    cell: {
      name: 'runtime-missing-html',
      language: 'ts',
      source: "import {view} from 'typerion:view';\nview.append(document.createElement('div'));"
    },
    run: {...IDLE_RUN, status: 'failed', error: `Error: ${describeMissingHtmlView('view')}`}
  },
  {
    cell: {
      name: 'canvas-element',
      language: 'ts',
      source: "import {canvas} from 'typerion:view';\ncanvas(() => {});"
    },
    run: {
      ...IDLE_RUN,
      status: 'failed',
      error:
        'TypeError: The HTML view is <div>, but canvas() needs a <canvas>. In the HTML tab, use <canvas data-view width="…" height="…">.'
    }
  },
  {
    cell: {
      name: 'imported-value',
      language: 'py',
      source: "from cell.settings import data\ndata['count'] = 3"
    },
    run: {
      ...IDLE_RUN,
      status: 'failed',
      error: 'TypeError: Imported values belong to the cell that made them. Copy the value to change it.'
    }
  },
  {
    cell: {
      name: 'shared-data-limit',
      language: 'ts',
      source: 'export const rows = Array.from({length: 100001}, () => ({}));'
    },
    run: {
      ...IDLE_RUN,
      status: 'failed',
      error:
        'Error: This cell shares too much plain data to protect in one run (100,000 objects or arrays, or 500,000 properties). Share a smaller result.'
    }
  },
  {
    cell: {name: 'global-value', language: 'ts', source: 'globalThis.answer = 42;'},
    run: {...IDLE_RUN, status: 'finished', leakedGlobals: ['answer']}
  }
];

const OVERSIZED_SET_VALUE_COUNT = 21;
const OVERSIZED_SET_SOURCE = [
  'kind',
  ...Array.from({length: OVERSIZED_SET_VALUE_COUNT}, (_, index) => `kind-${index}`)
].join('\n');

const INSPECTION_LABELS = {
  gone: 'Value no longer available',
  unanswered: 'Value did not load',
  loading: 'Waiting for the notebook',
  unreachable: 'Notebook could not run'
} as const;

const meta = {
  title: 'Editor/Hints',
  component: HintGallery,
  parameters: {controls: {disable: true}, layout: 'fullscreen'}
} satisfies Meta<typeof HintGallery>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EveryHint: Story = {
  play: async ({canvasElement}) => {
    await within(canvasElement).findByText('Hints ready', {}, {timeout: 60_000});
  }
};

/*
 * Components.
 */

function HintGallery() {
  const [store] = useState(createEditorStore);
  const [notebook, setNotebook] = useState(EXAMPLES);
  const [checked, setChecked] = useState<
    {notebook: Notebook; problems: readonly CompileProblem[]} | undefined
  >();
  const [error, setError] = useState<string | undefined>();
  const [checker] = useState(() => createNotebookChecker({resolve: async () => ({kind: 'missing'})}));
  useEffect(() => () => checker.dispose(), [checker]);
  useEffect(() => {
    const request = {isCurrent: true};
    void checker.check(notebook).then(answer => {
      if (!request.isCurrent) {
        return;
      }
      if (answer.kind !== 'checked') {
        setError(answer.message);
        return;
      }
      setChecked({notebook, problems: answer.result.problems});
    });
    return () => {
      request.isCurrent = false;
    };
  }, [checker, notebook]);
  const status = checked === undefined ? 'Checking examples…' : 'Hints ready';
  const visible = notebook.cells.filter(cell =>
    checked?.problems.some(problem => problem.kind === 'cell' && problem.cell === cell.name)
  );
  return (
    <Provider store={store}>
      <ReadyRuntime>
        <main className={gallery}>
          <EditorKeyboardHint />
          <h1>Hints and quick fixes</h1>
          <p>Hover an underline for its message, or use the same fix below the code.</p>
          <p>Live examples recheck edits and fixes. Output and recovery states use saved messages.</p>
          <p role="status">{error ?? status}</p>
          <Button size="sm" onPress={() => setNotebook(EXAMPLES)}>
            Reset examples
          </Button>
          <div className={cards}>
            {visible.map(cell => (
              <HintCell
                key={cell.name}
                cell={cell}
                problems={computeCellProblems(checked?.problems ?? [], cell.name, cell.source)}
                checkedSource={checked?.notebook.cells.find(each => each.name === cell.name)?.source}
                onSourceChange={source =>
                  setNotebook(current => ({
                    ...current,
                    cells: current.cells.map(each => (each.name === cell.name ? {...each, source} : each))
                  }))
                }
                onApplyFix={(_problem, fix) => {
                  if (fix.kind === 'view') {
                    setNotebook(current => ({
                      ...current,
                      cells: current.cells.map(each =>
                        each.name === cell.name
                          ? {...each, shell: {html: '<div data-view></div>', css: ''}}
                          : each
                      )
                    }));
                    return;
                  }
                  const plan = planFix(
                    notebook.cells,
                    cell.name,
                    fix,
                    checked?.notebook.cells.find(each => each.name === cell.name)?.source
                  );
                  if (plan !== undefined) {
                    setNotebook(current => ({
                      ...current,
                      cells: current.cells.map(each =>
                        each.name === plan.cellName
                          ? {
                              ...each,
                              source: plan.edits
                                .toSorted((left, right) => right.from - left.from)
                                .reduce(
                                  (source, edit) =>
                                    source.slice(0, edit.from) + edit.insert + source.slice(edit.to),
                                  each.source
                                )
                            }
                          : each
                      )
                    }));
                  }
                }}
              />
            ))}
            {OUTPUT_EXAMPLES.map(example => (
              <HintCell
                key={example.cell.name}
                {...example}
                problems={[]}
                checkedSource={example.cell.source}
              />
            ))}
            {CAPTURED_HINTS.map(example => (
              <div key={example.name} data-hint-origin={example.origin}>
                <HintCell
                  cell={example}
                  problems={[
                    {
                      from: 0,
                      to: example.source.split('\n')[0]!.length,
                      line: 1,
                      column: 1,
                      severity: example.severity,
                      message: example.message,
                      code: undefined,
                      isTypeError: false
                    }
                  ]}
                  checkedSource={example.source}
                />
              </div>
            ))}
            <DataHint columnType="number" source={'count\nmany'} />
            <DataHint columnType="boolean" source={'checked\nmaybe'} />
            <DataHint columnType="date" source={'observed\nnot-a-date'} />
            <DataHint columnType="text" source={'count\n12\nother'} />
            <DataHint columnType="text" role="set" source={OVERSIZED_SET_SOURCE} />
            <DataHint columnType="number" role="key" source={'record\n12'} />
            <InspectorHint outcome="gone" />
            <InspectorHint outcome="unanswered" />
            <InspectorHint outcome="loading" />
            <InspectorHint outcome="unreachable" />
          </div>
        </main>
      </ReadyRuntime>
    </Provider>
  );
}

function HintCell({
  cell,
  problems,
  checkedSource,
  run = IDLE_RUN,
  onSourceChange = IDLE_LINKS.onSourceChange,
  onApplyFix,
  renderSource
}: {
  readonly cell: Pick<Cell, 'name' | 'language' | 'source'>;
  readonly problems: Parameters<typeof CellView>[0]['problems'];
  readonly checkedSource: string | undefined;
  readonly run?: CellRun;
  readonly onSourceChange?: CellEditorLinks['onSourceChange'];
  readonly onApplyFix?: CellEditorLinks['onApplyFix'];
  readonly renderSource?: Parameters<typeof CellView>[0]['renderSource'];
}) {
  const [view, setView] = useState<CellSourceView | undefined>();
  const [typingLine, onTypingLineChange] = useState<number | undefined>();
  const shownProblems = problems.filter(
    problem => typingLine === undefined || problem.isSyntaxError !== true || problem.line !== typingLine
  );
  return (
    <CellView
      cell={cell}
      problems={shownProblems}
      run={run}
      runBlock={undefined}
      edits="unedited"
      notebookExports={undefined}
      renderView={undefined}
      figure={undefined}
      authoring={IDLE_AUTHORING}
      onStop={IDLE_LINKS.onRun}
      onControlChange={() => undefined}
      onInspectValue={async () => undefined}
      onRevealProblem={problem => view?.reveal(problem, 'focus')}
      links={{...IDLE_LINKS, onSourceChange, onApplyFix, onViewChange: setView, onTypingLineChange}}
      renderSource={
        renderSource ??
        (links => (
          <CellEditor
            cell={cell}
            readSource={() => cell.source}
            problems={shownProblems}
            checkedSource={checkedSource}
            links={links}
          />
        ))
      }
    />
  );
}

function DataHint({
  columnType,
  source,
  role
}: {
  readonly columnType: 'number' | 'boolean' | 'date' | 'text';
  readonly source: string;
  readonly role?: 'key' | 'set';
}) {
  const columnName = source.split('\n')[0]!;
  const [snapshot, setSnapshot] = useState<{source: string; columns: DataSettings}>(() => ({
    source,
    columns: {
      key: role === 'key' ? columnName : undefined,
      set: role === 'set' ? [columnName] : [],
      types: [{name: columnName, type: columnType}]
    }
  }));
  const cellName = `data-${role ?? columnType}`;
  const problems = readDataTable({name: cellName, source: snapshot.source, ...snapshot.columns}).issues.map(
    issue => {
      const span = issue.span ?? {from: 0, to: columnName.length};
      const before = snapshot.source.slice(0, span.from);
      return {
        ...span,
        line: before.split('\n').length,
        column: span.from - before.lastIndexOf('\n'),
        severity: issue.severity,
        message: issue.message,
        code: undefined,
        isTypeError: false
      };
    }
  );
  return (
    <section>
      <h2>Data: {role ?? columnType}</h2>
      <HintCell
        cell={{name: cellName, language: 'data', source: snapshot.source}}
        problems={problems}
        checkedSource={snapshot.source}
        renderSource={links => (
          <DataGrid
            cellName={cellName}
            {...snapshot}
            onChange={(source, columns) => setSnapshot({source, columns})}
            onViewChange={links.onViewChange}
            onActionsChange={() => undefined}
            onRun={() => undefined}
          />
        )}
      />
    </section>
  );
}

function InspectorHint({outcome}: {readonly outcome: 'gone' | 'unanswered' | 'loading' | 'unreachable'}) {
  const [expandedIds, onExpandedChange] = useState<ReadonlySet<string>>(
    () => new Set([JSON.stringify(['value'])])
  );
  const runtimeLoad: RuntimeLoad = outcome === 'gone' || outcome === 'unanswered' ? 'ready' : outcome;
  return (
    <section>
      <h2>{INSPECTION_LABELS[outcome]}</h2>
      <ValueInspector
        cellName={`inspection-${outcome}`}
        run={{completedRevision: 1, exports: [{name: 'value', preview: '{…}', isExpandable: true}]}}
        label={INSPECTION_LABELS[outcome]}
        inspection={{
          runtimeLoad,
          expandedIds,
          onExpandedChange,
          onInspect: async () => (outcome === 'gone' ? {outcome: 'gone'} : undefined)
        }}
      />
    </section>
  );
}

/*
 * Styles.
 */

const gallery = css({
  display: 'grid',
  gap: 'notebook',
  padding: 'notebook',
  color: 'text',
  backgroundColor: 'page'
});
const cards = css({
  display: 'grid',
  gridTemplateColumns: {base: 'minmax(0, 1fr)', sidebar: 'repeat(2, minmax(0, 1fr))'},
  gap: 'notebook.cells',
  alignItems: 'start'
});

/*
 * Helpers.
 */

function readExamples(source: string): Notebook {
  const result = readNotebookFile(source);
  if (result.notebook === undefined) {
    throw new Error(JSON.stringify(result.problems));
  }
  return result.notebook;
}
