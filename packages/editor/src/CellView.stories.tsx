import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import {Provider} from 'react-redux';

import {CellView} from '#/CellView.tsx';
import {IDLE_AUTHORING, IDLE_LINKS} from '#/fixableCell.fixture.tsx';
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

const meta = {
  title: 'Editor/Cell states',
  component: CellState,
  parameters: {controls: {disable: true}},
  args: {run: CURRENT, edits: 'unedited'},
  render: args => <CellState {...args} />
} satisfies Meta<typeof CellState>;
export default meta;
type Story = StoryObj<typeof meta>;

export const NeverRun: Story = {args: {run: IDLE_RUN}};
export const RunningFirstRun: Story = {args: {run: {...IDLE_RUN, status: 'running'}}};
export const RunningOverOldResult: Story = {args: {run: {...CURRENT, status: 'running'}}};
export const Current: Story = {};
export const EditedSince: Story = {
  args: {run: {...CURRENT, outdated: 'Source changed since this ran'}, edits: 'edited'}
};
export const InputChangedSince: Story = {
  args: {run: {...CURRENT, outdated: 'amount changed since this ran'}}
};
export const Failed: Story = {
  args: {run: {...IDLE_RUN, status: 'failed', error: 'The value must be a number.'}}
};
export const FailedAfterEdit: Story = {
  args: {
    run: {
      ...CURRENT,
      status: 'failed',
      outdated: 'Source changed since this ran',
      error: 'The value must be a number.'
    },
    edits: 'edited'
  }
};

export const FailedPublishedReplacement: Story = {args: {run: FAILED_RECORD}};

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
