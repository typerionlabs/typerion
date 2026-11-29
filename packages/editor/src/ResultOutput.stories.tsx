import type {Meta, StoryObj} from '@storybook/react-vite';

import {ResultOutput} from '#/ResultOutput.tsx';
import {IDLE_RUN} from '#/runStates.ts';

const meta: Meta<typeof ResultOutput> = {
  title: 'Editor/ResultOutput',
  component: ResultOutput,
  parameters: {controls: {disable: true}},
  decorators: [
    Story => (
      <main>
        <Story />
      </main>
    )
  ],
  args: {cellName: 'answer', run: IDLE_RUN, children: <p>Run this cell to make its output.</p>}
};
export default meta;
type Story = StoryObj<typeof meta>;

export const NeverRun: Story = {name: 'Never run'};
export const FirstRun: Story = {name: 'First run', args: {run: {...IDLE_RUN, status: 'running'}}};
