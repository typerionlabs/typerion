import type {Meta, StoryObj} from '@storybook/react-vite';
import type {ControlDescriptor} from '@typerionlabs/runtime';
import {useState} from 'react';

import {NINE_CONTROLS} from '#/controlSet.fixture.ts';
import {ReadCell} from '#/ReadCell.tsx';
import {IDLE_RUN} from '#/runStates.ts';
import type {CellRun} from '#/runStates.ts';
import {createRunStore} from '#/runStore.ts';
import type {ArticleCell, ReaderRuntime} from '#/types/reader.ts';

/*
 * Types.
 */

type CellShape = {
  readonly cell: ArticleCell['cell'];
  readonly run: Partial<CellRun>;
};

/*
 * Constants.
 */

/** No sandbox answers here, so a figure holds its place without drawing. */
const UNSERVED_SANDBOX = 'http://sandbox.localhost:1';

const SOURCE =
  "import {choice, multiselect} from 'typerion:input';\n\nexport const restDays = multiselect({label: 'Rest days', options: WEEKDAYS});";

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const DAY_CONTROLS: readonly ControlDescriptor[] = [
  {
    kind: 'choice',
    id: 0,
    label: 'Today',
    options: WEEKDAYS.map(day => ({value: day, label: day, icon: undefined})),
    value: 'Wednesday'
  },
  {
    kind: 'multiselect',
    id: 1,
    label: 'Rest days',
    options: WEEKDAYS.map(day => ({value: day, label: day, icon: undefined})),
    value: ['Saturday', 'Sunday']
  }
];

const SMOOTHING: ControlDescriptor = {
  kind: 'slider',
  id: 0,
  label: 'Smoothing',
  min: 0,
  max: 1,
  step: 0.05,
  value: 0.35,
  defaultValue: 0.35,
  unit: undefined,
  scale: 'linear',
  isReversed: false
};

const TABLE: CellRun['display'] = {
  kind: 'table',
  columns: [
    {name: 'day', align: 'start'},
    {name: 'amount', align: 'end'}
  ],
  rows: [
    ['Mon 26', '34'],
    ['Tue 27', '52'],
    ['Wed 28', '41']
  ],
  rowCount: 3,
  tableId: 0
};

const FIGURE: CellRun['display'] = {
  kind: 'svg',
  markup:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><rect x="10" y="10" width="20" height="30"/></svg>'
};

const meta: Meta<typeof ReadCell> = {
  title: 'Editor/ReadCell',
  component: ReadCell,
  parameters: {controls: {disable: true}},
  render: () => (
    <CellStory shape={{cell: {name: 'weekdays', language: 'ts', source: SOURCE, read: ['code']}, run: {}}} />
  )
};
export default meta;
type Story = StoryObj<typeof meta>;

/** Code alone is a card of one section. */
export const CodeOnly: Story = {name: 'Code only'};

/** Code and the controls it draws, with no result, are two sections. */
export const CodeAndControls: Story = {
  name: 'Code and controls',
  render: () => (
    <CellStory
      shape={{
        cell: {name: 'weekdays', language: 'ts', source: SOURCE, read: ['code', 'output']},
        run: {controls: DAY_CONTROLS}
      }}
    />
  )
};

/** Code, the result and the controls that drive it are three sections, in that order. */
export const CodeResultAndControls: Story = {
  name: 'Code, result and controls',
  render: () => (
    <CellStory
      shape={{
        cell: {
          name: 'readings',
          language: 'sql',
          source: 'select day, amount from readings',
          read: ['code', 'output']
        },
        run: {controls: [SMOOTHING], display: TABLE}
      }}
    />
  )
};

/** With its code hidden, a cell is its chart and its control. */
export const HiddenCodeChartAndControl: Story = {
  name: 'Hidden code, a chart and its control',
  render: () => (
    <CellStory
      shape={{
        cell: {name: 'level', language: 'ts', source: 'chart(level)', read: ['output']},
        run: {controls: [SMOOTHING], display: FIGURE}
      }}
    />
  )
};

/** Nine controls take as many columns as fit, each as many as it spans. */
export const NineControls: Story = {
  name: 'Nine controls',
  render: () => (
    <CellStory
      shape={{
        cell: {name: 'week', language: 'ts', source: 'chart(week)', read: ['code', 'output']},
        run: {controls: NINE_CONTROLS}
      }}
    />
  )
};

export const Failed: Story = {
  render: () => (
    <CellStory
      shape={{
        cell: {name: 'answer', language: 'ts', source: 'export const answer = 42;', read: ['output']},
        run: {status: 'failed', error: 'The value must be a number.'}
      }}
    />
  )
};

/** A result whose input changed says so on the line above it, at the content's edge. */
export const InputChanged: Story = {
  name: 'Input changed',
  render: () => (
    <CellStory
      shape={{
        cell: {
          name: 'readings',
          language: 'sql',
          source: 'select day, amount from readings',
          read: ['code', 'output']
        },
        run: {controls: [SMOOTHING], display: TABLE, outdated: [{name: 'days', kind: 'changed'}]}
      }}
    />
  )
};

/** A run that outlasts a moment sweeps the line above the result, and says nothing in words. */
export const SlowUpdate: Story = {
  name: 'Slow update',
  render: () => (
    <CellStory
      shape={{
        cell: {name: 'level', language: 'py', source: 'chart(level)', read: ['code', 'output']},
        run: {controls: [SMOOTHING], display: FIGURE, status: 'running'}
      }}
    />
  )
};

/*
 * Components.
 */

function CellStory({shape}: {shape: CellShape}) {
  const [runtime] = useState(() => createRuntime(shape));
  return (
    <main>
      <ol>
        <ReadCell
          entry={{id: shape.cell.name, cell: shape.cell}}
          prepared={undefined}
          marks={{citations: new Map(), notes: new Map()}}
          problems={[]}
          runtime={runtime}
        />
      </ol>
    </main>
  );
}

/*
 * Helpers.
 */

/** A reader's runtime that has finished the one cell, and answers nothing more. */
function createRuntime({cell, run}: CellShape): ReaderRuntime {
  const runs = createRunStore();
  runs.update(current => ({
    ...current,
    cells: new Map([[cell.name, {...IDLE_RUN, status: 'finished', completedRevision: 1, ...run}]])
  }));
  return {
    runs,
    sandboxOrigin: UNSERVED_SANDBOX,
    runtimeKey: 0,
    runId: 0,
    onReachCell: () => undefined,
    onRunCell: () => undefined,
    onStopCell: () => undefined,
    onControlChange: () => undefined,
    onQueryTable: async () => undefined,
    onRedrawChart: async () => undefined,
    onInspectValue: async () => undefined,
    onPickRows: () => 'refused',
    onMatchRows: () => 'refused',
    onRetry: () => undefined
  };
}
