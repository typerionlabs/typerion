import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import {Provider} from 'react-redux';
import {expect, waitFor, within} from 'storybook/test';

import {CellView} from '#/CellView.tsx';
import {IDLE_AUTHORING, IDLE_LINKS} from '#/fixableCell.fixture.tsx';
import {CapturedCellHints, LiveCellHints, OutputCellHints} from '#/hintStories.fixture.tsx';
import {renderOutputState} from '#/outputStates.fixture.tsx';
import {readRecordedRun} from '#/recordedRun.ts';
import {applyRuntimeMessage, IDLE_RUN} from '#/runStates.ts';
import type {CellRun} from '#/runStates.ts';
import {ReadyRuntime} from '#/runtimeLoad.fixture.tsx';
import {createEditorStore} from '#/state/store.ts';

/*
 * Constants.
 */

const CHECKER_READY_MS = 60_000;

const CURRENT: CellRun = {
  ...IDLE_RUN,
  status: 'finished',
  completedRevision: 1,
  durationMs: 7,
  logs: [{level: 'log', text: '81'}]
};

const RECORDED = readRecordedRun(
  {
    version: 2,
    notebookHash: '',
    frameCssHash: '',
    cells: new Map([
      ['answer', {status: 'finished', exports: [], controls: [], logs: CURRENT.logs, omittedLogs: 0}]
    ]),
    omitted: []
  },
  new Map(),
  'unreadable'
)!;

const FAILED_RECORD = applyRuntimeMessage(RECORDED, {
  channel: 'typerion-runtime',
  type: 'cell-failed',
  name: 'answer',
  runId: 1,
  durationMs: 7,
  error: 'The value must be a number.'
}).cells.get('answer')!;

const meta: Meta<typeof CellView> = {
  title: 'Editor/CellView',
  component: CellView,
  parameters: {controls: {disable: true}},
  args: {run: CURRENT, edits: 'unedited'},
  render: args => <CellState run={args.run} edits={args.edits} />
};
export default meta;
type Story = StoryObj<typeof meta>;

export const NeverRun: Story = {name: 'Never run', args: {run: IDLE_RUN}};
export const RunningFirstRun: Story = {
  name: 'Running first run',
  args: {run: {...IDLE_RUN, status: 'running'}}
};
export const RunningOverOldResult: Story = {
  name: 'Running over old result',
  args: {run: {...CURRENT, status: 'running'}}
};
export const Current: Story = {};
export const EditedSince: Story = {
  name: 'Edited since',
  args: {run: {...CURRENT, outdated: 'code' as const}, edits: 'edited'}
};
export const InputChangedSince: Story = {
  name: 'Input changed since',
  args: {run: {...CURRENT, outdated: [{name: 'amount', kind: 'changed' as const}]}}
};
export const Failed: Story = {
  args: {run: {...IDLE_RUN, status: 'failed', error: 'The value must be a number.'}}
};
export const FailedAfterEdit: Story = {
  name: 'Failed after edit',
  args: {
    run: {
      ...CURRENT,
      status: 'failed',
      outdated: 'code' as const,
      error: 'The value must be a number.'
    },
    edits: 'edited'
  }
};

export const FailedPublishedReplacement: Story = {
  name: 'Failed published replacement',
  args: {run: FAILED_RECORD}
};

export const SharedValue: Story = {name: 'Shared value', render: () => renderOutputState('Fresh')};
export const OneChangedInput: Story = {
  name: 'One changed input',
  render: () => renderOutputState('OneChangedInput')
};
export const SeveralChangedInputs: Story = {
  name: 'Several changed inputs',
  render: () => renderOutputState('SeveralChangedInputs')
};
export const OutputCodeChanged: Story = {
  name: 'Output code changed',
  render: () => renderOutputState('OwnCodeChanged')
};
export const RerunningSharedValue: Story = {
  name: 'Rerunning shared value',
  render: () => renderOutputState('Rerunning')
};
export const FailedReplacement: Story = {
  name: 'Failed replacement',
  render: () => renderOutputState('FailedReplacement')
};
export const SkippedReplacement: Story = {
  name: 'Skipped replacement',
  render: () => renderOutputState('SkippedReplacement')
};
export const NoOutput: Story = {name: 'No output', render: () => renderOutputState('NoOutput')};
export const Held: Story = {render: () => renderOutputState('Held')};
export const RunRequested: Story = {name: 'Run requested', render: () => renderOutputState('RunRequested')};
export const RunQueued: Story = {name: 'Run queued', render: () => renderOutputState('RunQueued')};
export const StoppedReplacement: Story = {
  name: 'Stopped replacement',
  render: () => renderOutputState('StoppedReplacement')
};
export const InputDeleted: Story = {name: 'Input deleted', render: () => renderOutputState('InputDeleted')};
export const ErrorsBeforeRerun: Story = {
  name: 'Errors before rerun',
  render: () => renderOutputState('ErrorsBeforeRerun')
};
export const WaitingForAFile: Story = {
  name: 'Waiting for a file',
  render: () => renderOutputState('WaitingForAFile')
};
export const SkippedWithoutANamedInput: Story = {
  name: 'Skipped without a named input',
  render: () => renderOutputState('SkippedWithoutANamedInput')
};
export const FreshTextOutput: Story = {
  name: 'Fresh text output',
  render: () => renderOutputState('FreshTextOutput')
};
export const ChangedTextInput: Story = {
  name: 'Changed text input',
  render: () => renderOutputState('ChangedTextInput')
};
export const UpdatingTextOutput: Story = {
  name: 'Updating text output',
  render: () => renderOutputState('UpdatingTextOutput')
};
export const LongChangedTextInput: Story = {
  name: 'Long changed text input',
  render: () => renderOutputState('LongChangedTextInput')
};
export const ObservableSlider: Story = {
  ...createLiveDiagnosticStory('observable-slider'),
  name: 'Observable slider arguments'
};
export const SliderBounds: Story = {
  ...createLiveDiagnosticStory('slider-bounds'),
  name: 'Slider bounds arguments'
};
export const MissingImport: Story = {...createLiveDiagnosticStory('missing-import'), name: 'Missing import'};
export const PrivateName: Story = {...createLiveDiagnosticStory('private-name'), name: 'Private name'};
export const ObservableViewof: Story = {
  ...createLiveDiagnosticStory('observable-viewof'),
  name: 'Observable viewof syntax'
};
export const MissingHtml: Story = {...createLiveDiagnosticStory('missing-html'), name: 'Missing HTML view'};
export const CanvasHtml: Story = {
  ...createLiveDiagnosticStory('canvas-html'),
  name: 'Missing canvas HTML view'
};
export const RegistryPrefix: Story = {
  ...createLiveDiagnosticStory('registry-prefix'),
  name: 'Registry prefix'
};
export const NodeImport: Story = {...createLiveDiagnosticStory('node-import'), name: 'Node import'};
export const JsrImport: Story = {...createLiveDiagnosticStory('jsr-import'), name: 'JSR import'};
export const UrlImport: Story = {...createLiveDiagnosticStory('url-import'), name: 'URL import'};
export const PythonImport: Story = {
  ...createLiveDiagnosticStory('python-import'),
  name: 'Missing Python import'
};
export const PythonShare: Story = {...createLiveDiagnosticStory('python-share'), name: 'Private Python name'};
export const PythonMagic: Story = {
  ...createLiveDiagnosticStory('python-magic'),
  name: 'Python notebook magic'
};
export const PythonSyntax: Story = {...createLiveDiagnosticStory('python-syntax'), name: 'Python syntax'};
export const PythonQualify: Story = {
  ...createLiveDiagnosticStory('python-qualify'),
  name: 'Python module qualification'
};
export const PythonNameFixes: Story = {
  ...createLiveDiagnosticStory('python-name-fixes'),
  name: 'Python name fixes'
};
export const PythonDynamicImport: Story = {
  ...createLiveDiagnosticStory('python-dynamic-import'),
  name: 'Dynamic Python exports'
};
export const PythonCodeImport: Story = {
  ...createLiveDiagnosticStory('python-code-import'),
  name: 'TypeScript code in Python'
};
export const RCodeImport: Story = {
  ...createLiveDiagnosticStory('r-code-import'),
  name: 'TypeScript code in R'
};
export const PythonCodeInTypescript: Story = {
  ...createLiveDiagnosticStory('python-code-in-typescript'),
  name: 'Python code in TypeScript'
};
export const RShare: Story = {...createLiveDiagnosticStory('r-share'), name: 'Private R name'};
export const SqlName: Story = {...createLiveDiagnosticStory('sql-name'), name: 'SQL table name'};
export const SqlValue: Story = {...createLiveDiagnosticStory('sql-value'), name: 'SQL scalar used as table'};
export const SqlExport: Story = {...createLiveDiagnosticStory('sql-export'), name: 'SQL export name'};
export const SqlNotTable: Story = {
  ...createLiveDiagnosticStory('sql-not-table'),
  name: 'SQL export is not a table'
};
export const SqlParameter: Story = {
  ...createLiveDiagnosticStory('sql-parameter'),
  name: 'SQL table used as parameter'
};
export const SqlMissingValue: Story = {
  ...createLiveDiagnosticStory('sql-missing-value'),
  name: 'SQL missing parameter export'
};
export const SqlTableName: Story = {
  ...createLiveDiagnosticStory('sql-table-name'),
  name: 'SQL unfinished table name'
};
export const SqlTableValue: Story = {...createLiveDiagnosticStory('sql-table-value'), name: 'SQL row export'};
export const ForwardImport: Story = {...createLiveDiagnosticStory('forward-import'), name: 'Forward import'};

export const PackageConnection: Story = {
  ...createCapturedDiagnosticStory('package-connection'),
  name: 'Package connection failure'
};
export const PackageVersion: Story = {
  ...createCapturedDiagnosticStory('package-version'),
  name: 'Package version failure'
};
export const RuntimePackageConnection: Story = {
  ...createCapturedDiagnosticStory('runtime-package-connection'),
  name: 'Runtime package connection failure'
};
export const PackageUntyped: Story = {
  ...createCapturedDiagnosticStory('package-untyped'),
  name: 'Untyped package'
};
export const PackageTypesTooLarge: Story = {
  ...createCapturedDiagnosticStory('package-types-too-large'),
  name: 'Package types too large'
};
export const PackageTypesIncomplete: Story = {
  ...createCapturedDiagnosticStory('package-types-incomplete'),
  name: 'Incomplete package types'
};
export const RCodeNotebook: Story = {
  ...createCapturedDiagnosticStory('r-code-notebook'),
  name: 'R code in TypeScript'
};
export const DotLiveValue: Story = {
  ...createCapturedDiagnosticStory('dot-live-value'),
  name: 'Invalid live DOT value'
};
export const MermaidLiveValue: Story = {
  ...createCapturedDiagnosticStory('mermaid-live-value'),
  name: 'Invalid live Mermaid value'
};
export const MermaidLabel: Story = {
  ...createCapturedDiagnosticStory('mermaid-label'),
  name: 'Unsafe Mermaid label'
};
export const DotSyntax: Story = {...createCapturedDiagnosticStory('dot-syntax'), name: 'DOT syntax'};
export const DotAttributes: Story = {
  ...createCapturedDiagnosticStory('dot-attributes'),
  name: 'DOT attributes'
};
export const MermaidSyntax: Story = {
  ...createCapturedDiagnosticStory('mermaid-syntax'),
  name: 'Mermaid syntax'
};
export const MermaidDiagramType: Story = {
  ...createCapturedDiagnosticStory('mermaid-diagram-type'),
  name: 'Mermaid diagram type'
};
export const MermaidConnection: Story = {
  ...createCapturedDiagnosticStory('mermaid-connection'),
  name: 'Mermaid connection failure'
};
export const DiagramCheckUnavailable: Story = {
  ...createCapturedDiagnosticStory('diagram-check-unavailable'),
  name: 'Diagram check unavailable'
};

export const PageElement: Story = {...createOutputHintStory('page-element'), name: 'Exported page element'};
export const PythonLastValue: Story = {
  ...createOutputHintStory('python-last-value'),
  name: 'Unshown Python last value'
};
export const PythonDataFrame: Story = {
  ...createOutputHintStory('python-data-frame'),
  name: 'Unshown Python data frame'
};
export const RuntimeMissingHtml: Story = {
  ...createOutputHintStory('runtime-missing-html'),
  name: 'Runtime missing HTML view'
};
export const CanvasElement: Story = {
  ...createOutputHintStory('canvas-element'),
  name: 'Wrong canvas element'
};
export const ImportedValue: Story = {
  ...createOutputHintStory('imported-value'),
  name: 'Imported value mutation'
};
export const SharedDataLimit: Story = {
  ...createOutputHintStory('shared-data-limit'),
  name: 'Shared data limit'
};
export const GlobalValue: Story = {...createOutputHintStory('global-value'), name: 'Leaked global value'};

/*
 * Components.
 */

function CellState({run, edits}: {run: CellRun; edits: 'edited' | 'unedited'}) {
  const [store] = useState(createEditorStore);
  return (
    <Provider store={store}>
      <ReadyRuntime>
        <main>
          <CellView
            cell={{name: 'answer', language: 'ts', source: 'console.log(9 * 9);'}}
            renderSource={() => <pre>console.log(9 * 9);</pre>}
            links={IDLE_LINKS}
            problems={[]}
            run={run}
            runBlock={undefined}
            edits={edits}
            notebookExports={undefined}
            renderView={undefined}
            figure={undefined}
            authoring={IDLE_AUTHORING}
            onStop={() => undefined}
            onControlChange={() => undefined}
            onInspectValue={async () => undefined}
          />
        </main>
      </ReadyRuntime>
    </Provider>
  );
}

/*
 * Helpers.
 */

function createLiveDiagnosticStory(cellName: string): Story {
  return {
    render: () => <LiveCellHints cellName={cellName} />,
    play: async context => {
      await within(context.canvasElement).findByText('Hints ready', {}, {timeout: CHECKER_READY_MS});
      await waitForSingleCell(context);
      // The editor applies checked underlines after its mount reaches React.
      await waitFor(
        () => expect(context.canvasElement.querySelector('.cm-lintRange, .cm-lintPoint')).not.toBeNull(),
        {timeout: CHECKER_READY_MS}
      );
    }
  };
}

function createCapturedDiagnosticStory(cellName: string): Story {
  return {render: () => <CapturedCellHints cellName={cellName} />, play: waitForSingleCell};
}

function createOutputHintStory(cellName: string): Story {
  return {render: () => <OutputCellHints cellName={cellName} />, play: waitForSingleCell};
}

/** A diagnostic canvas owns one cell, including after its lazy editor mounts. */
async function waitForSingleCell({canvasElement}: {canvasElement: HTMLElement}): Promise<void> {
  const canvas = within(canvasElement);
  await canvas.findByRole('article', {name: /^Cell /});
  if (canvas.queryByRole('button', {name: /^Edit text of cell /}) !== null) {
    return;
  }
  await waitFor(() => expect(canvasElement.querySelector('.cm-content')).not.toBeNull(), {
    timeout: CHECKER_READY_MS
  });
}
