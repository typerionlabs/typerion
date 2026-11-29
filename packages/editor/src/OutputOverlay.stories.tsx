import type {Meta, StoryObj} from '@storybook/react-vite';

import {OutputOverlay} from '#/OutputOverlay.tsx';
import {IDLE_RUN} from '#/runStates.ts';

const CAPTION_SPACE_PX = 32;

const meta: Meta<typeof OutputOverlay> = {
  title: 'Editor/OutputOverlay',
  component: OutputOverlay,
  parameters: {controls: {disable: true}},
  decorators: [
    Story => (
      <main style={{paddingBlockStart: CAPTION_SPACE_PX}}>
        <Story />
      </main>
    )
  ],
  args: {
    cellName: 'answer',
    run: {...IDLE_RUN, status: 'finished', completedRevision: 1, outdated: 'code'},
    children: <p>110</p>
  }
};
export default meta;
type Story = StoryObj<typeof meta>;

export const ChangedCode: Story = {name: 'Changed code'};
export const Empty: Story = {args: {hasOutput: false, children: undefined}};
export const CurrentText: Story = {
  name: 'Current text',
  args: {language: 'md', run: IDLE_RUN, children: <p>Current prose.</p>}
};
