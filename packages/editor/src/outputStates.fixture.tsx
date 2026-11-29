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

const OUTPUT_STATES = {
  Fresh: {},
  OneChangedInput: {run: {...CURRENT, outdated: [{name: 'days', kind: 'changed'}]}},
  SeveralChangedInputs: {
    run: {...CURRENT, outdated: ['days', 'hours', 'minutes'].map(name => ({name, kind: 'changed' as const}))}
  },
  OwnCodeChanged: {run: {...CURRENT, outdated: 'code'}},
  Rerunning: {run: {...CURRENT, status: 'running'}},
  FailedReplacement: {run: FAILED},
  SkippedReplacement: {run: {...CURRENT, status: 'skipped', blockedBy: 'days'}},
  NoOutput: {run: {...CURRENT, exports: []}},
  Held: {run: {...CURRENT, waitingOn: 'days'}},
  RunRequested: {turn: 'requested'},
  RunQueued: {turn: 'queued'},
  StoppedReplacement: {run: {...FAILED, stop: 'stopped', durationMs: 2000}},
  InputDeleted: {run: {...CURRENT, outdated: [{name: 'days', kind: 'removed'}]}},
  ErrorsBeforeRerun: {hasErrors: true},
  WaitingForAFile: {run: {...FAILED, waitingForFile: 'file'}},
  SkippedWithoutANamedInput: {run: {...CURRENT, status: 'skipped'}},
  FreshTextOutput: {run: TEXT, language: 'md'},
  ChangedTextInput: {run: {...TEXT, outdated: [{name: 'days', kind: 'changed'}]}, language: 'md'},
  UpdatingTextOutput: {run: {...TEXT, status: 'running'}, language: 'md'},
  LongChangedTextInput: {
    run: {
      ...TEXT,
      outdated: [{name: 'a_very_long_input_cell_name_that_does_not_fit_on_a_phone', kind: 'changed'}]
    },
    language: 'md'
  }
} satisfies Record<string, Parameters<typeof OutputState>[0]>;

/*
 * Components.
 */

function OutputState({
  run = CURRENT,
  turn,
  language = 'ts',
  hasErrors = false
}: {
  readonly run?: CellRun;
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

/*
 * Helpers.
 */

/** The real cell owns these output-label scenarios, including the header and text preview. */
export function renderOutputState(state: keyof typeof OUTPUT_STATES) {
  return <OutputState {...OUTPUT_STATES[state]} />;
}
