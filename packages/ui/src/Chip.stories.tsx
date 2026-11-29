import type {Meta, StoryObj} from '@storybook/react-vite';

import {Chip} from '#/Chip.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/Chip',
  component: Chip,
  args: {children: 'Python'},
  argTypes: {children: {control: 'text'}},
  parameters: {controls: {include: ['children']}}
} satisfies Meta<typeof Chip>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
