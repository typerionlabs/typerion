import type {Meta, StoryObj} from '@storybook/react-vite';

import {InlineCode} from '#/InlineCode.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/InlineCode',
  component: InlineCode,
  args: {children: 'byName'},
  argTypes: {children: {control: 'text'}},
  parameters: {controls: {include: ['children']}},
  render: args => (
    <p>
      Import <InlineCode {...args} /> to look up a row by its unique name.
    </p>
  )
} satisfies Meta<typeof InlineCode>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
