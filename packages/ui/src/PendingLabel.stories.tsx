import type {Meta, StoryObj} from '@storybook/react-vite';

import {PendingLabel} from '#/Spinner.tsx';

const meta = {
  title: 'UI/PendingLabel',
  component: PendingLabel,
  args: {isPending: true, children: 'Saving…'},
  argTypes: {children: {control: 'text'}},
  parameters: {controls: {include: ['isPending', 'children']}}
} satisfies Meta<typeof PendingLabel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Settled: Story = {args: {isPending: false, children: 'Saved'}};
