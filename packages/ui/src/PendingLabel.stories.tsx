import type {Meta, StoryObj} from '@storybook/react-vite';

import {PendingLabel} from '#/Spinner.tsx';

const meta = {
  title: 'UI/PendingLabel',
  component: PendingLabel,
  args: {isPending: true, placement: 'trailing', children: 'Saving…'},
  argTypes: {
    children: {control: 'text'},
    placement: {control: 'inline-radio', options: ['leading', 'trailing'], if: {arg: 'isPending'}}
  },
  parameters: {controls: {include: ['isPending', 'placement', 'children']}}
} satisfies Meta<typeof PendingLabel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Leading: Story = {args: {placement: 'leading'}};
export const Settled: Story = {args: {isPending: false, children: 'Saved'}};
