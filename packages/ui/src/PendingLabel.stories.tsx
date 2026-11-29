import type {Meta, StoryObj} from '@storybook/react-vite';

import {PendingLabel} from '#/Spinner.tsx';

const meta = {
  title: 'UI/PendingLabel',
  component: PendingLabel,
  args: {status: 'pending', children: "Checking that you're human…"},
  argTypes: {
    status: {control: 'select', options: ['pending', 'complete', 'settled']},
    children: {control: 'text'}
  },
  parameters: {controls: {include: ['status', 'children']}}
} satisfies Meta<typeof PendingLabel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Pending: Story = {};
export const Complete: Story = {args: {status: 'complete', children: 'Human check complete.'}};
export const Settled: Story = {args: {status: 'settled', children: 'Human check stopped.'}};
