import type {Meta, StoryObj} from '@storybook/react-vite';

import {SweepLine} from '#/SweepLine.tsx';
import {css} from '#styled-system/css/index.js';

const meta = {
  title: 'UI/SweepLine',
  component: SweepLine,
  args: {isRunning: false},
  parameters: {controls: {disable: true}},
  render: args => (
    <div
      className={css({
        position: 'relative',
        width: 'controlColumn',
        borderTopWidth: 'control',
        borderTopStyle: 'solid',
        borderTopColor: 'border'
      })}
    >
      <SweepLine {...args} />
    </div>
  )
} satisfies Meta<typeof SweepLine>;

export default meta;

type Story = StoryObj<typeof meta>;

/** Nothing runs, so the line is the divider alone. */
export const Resting: Story = {};

/** Work that outlasts the delay sweeps the divider, or tints it under reduced motion. */
export const Running: Story = {args: {isRunning: true}};
