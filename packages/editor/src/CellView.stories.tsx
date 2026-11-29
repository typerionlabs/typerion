import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import {Provider} from 'react-redux';
import {within} from 'storybook/test';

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
export const LiveDiagnosticFixes: Story = {
  name: 'Live diagnostic fixes',
  render: () => <LiveCellHints />,
  play: async ({canvasElement}) => {
    await within(canvasElement).findByText('Hints ready', {}, {timeout: 60_000});
  }
};
export const CapturedDiagnostics: Story = {name: 'Captured diagnostics', render: () => <CapturedCellHints />};
export const OutputHints: Story = {name: 'Output hints', render: () => <OutputCellHints />};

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
