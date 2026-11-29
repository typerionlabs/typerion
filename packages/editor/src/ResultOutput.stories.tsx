import type {Meta, StoryObj} from '@storybook/react-vite';
import {useState} from 'react';
import {Provider} from 'react-redux';

import {CellView} from '#/CellView.tsx';
import {IDLE_AUTHORING, IDLE_LINKS} from '#/fixableCell.fixture.tsx';
import {FILE_WAIT_WORDS} from '#/lib/fileWait.ts';
import {IDLE_RUN} from '#/runStates.ts';
import type {CellRun, CellTurn} from '#/runStates.ts';
import {ReadyRuntime} from '#/runtimeLoad.fixture.tsx';
import {createEditorStore} from '#/state/store.ts';

/*
 * Constants.
 */

const CURRENT: CellRun = {
  ...IDLE_RUN,
  status: 'finished',
  completedRevision: 1,
  durationMs: 12,
  exports: [{name: 'temperature', preview: '18.4 °C'}]
};
const TEXT: CellRun = {
  ...CURRENT,
  exports: [],
  text: {expressions: ['cell.days.value'], values: ['18.4 °C']}
};
const FAILED: CellRun = {...CURRENT, status: 'failed', error: 'The value must be a number.'};

const meta = {
  title: 'Editor/Output label',
  component: OutputState,
  parameters: {controls: {disable: true}},
  args: {run: CURRENT},
  render: args => <OutputState {...args} />
} satisfies Meta<typeof OutputState>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Fresh: Story = {};
export const OneChangedInput: Story = {
  args: {run: {...CURRENT, outdated: [{name: 'days', kind: 'changed'}]}}
};
export const SeveralChangedInputs: Story = {
  args: {
    run: {...CURRENT, outdated: ['days', 'hours', 'minutes'].map(name => ({name, kind: 'changed' as const}))}
  }
};
export const OwnCodeChanged: Story = {args: {run: {...CURRENT, outdated: 'code'}}};
export const Rerunning: Story = {args: {run: {...CURRENT, status: 'running'}}};
export const FailedReplacement: Story = {args: {run: FAILED}};
export const SkippedReplacement: Story = {args: {run: {...CURRENT, status: 'skipped', blockedBy: 'days'}}};
export const NeverRun: Story = {args: {run: IDLE_RUN}};
export const NoOutput: Story = {args: {run: {...CURRENT, exports: []}}};
export const Held: Story = {args: {run: {...CURRENT, waitingOn: 'days'}}};
export const RunRequested: Story = {args: {turn: 'requested'}};
export const RunQueued: Story = {args: {turn: 'queued'}};
export const FirstRun: Story = {args: {run: {...IDLE_RUN, status: 'running'}}};
export const FirstRunFailed: Story = {args: {run: {...IDLE_RUN, status: 'failed', error: FAILED.error}}};
export const StoppedReplacement: Story = {args: {run: {...FAILED, stop: 'stopped', durationMs: 2000}}};
export const InputDeleted: Story = {
  args: {run: {...CURRENT, outdated: [{name: 'days', kind: 'removed'}]}}
};
export const ErrorsBeforeRerun: Story = {args: {hasErrors: true}};
export const WaitingForAFile: Story = {args: {run: {...FAILED, waitingForFile: 'file'}}};
export const SkippedWithoutANamedInput: Story = {args: {run: {...CURRENT, status: 'skipped'}}};
export const FreshTextOutput: Story = {args: {run: TEXT, language: 'md'}};
export const ChangedTextInput: Story = {
  args: {run: {...TEXT, outdated: [{name: 'days', kind: 'changed'}]}, language: 'md'}
};
export const UpdatingTextOutput: Story = {args: {run: {...TEXT, status: 'running'}, language: 'md'}};
export const LongChangedTextInput: Story = {
  args: {
    run: {
      ...TEXT,
      outdated: [{name: 'a_very_long_input_cell_name_that_does_not_fit_on_a_phone', kind: 'changed'}]
    },
    language: 'md'
  }
};

/*
 * Components.
 */

function OutputState({
  run,
  turn,
  language = 'ts',
  hasErrors = false
}: {
  readonly run: CellRun;
  readonly turn?: CellTurn;
  readonly language?: 'ts' | 'md';
  readonly hasErrors?: boolean;
}) {
  const [store] = useState(createEditorStore);
  return (
    <Provider store={store}>
      <ReadyRuntime>
        <main>
          <CellView
            cell={{name: 'vega', language, source: language === 'md' ? '${cell.days.value}' : ''}}
            renderSource={() => undefined}
            links={IDLE_LINKS}
            problems={
              hasErrors
                ? [
                    {
                      from: 0,
                      to: 1,
                      line: 1,
                      column: 1,
                      severity: 'error',
                      message: 'The value must be a number.',
                      code: 'TS2322',
                      isTypeError: true
                    }
                  ]
                : []
            }
            run={run}
            turn={turn}
            runBlock={undefined}
            fileWait={run.waitingForFile === undefined ? undefined : FILE_WAIT_WORDS.bare}
            edits={run.outdated === 'code' ? 'edited' : 'unedited'}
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
