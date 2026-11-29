import type {Meta, StoryObj} from '@storybook/react-vite';

import {Chip} from '#/Chip.tsx';
import {Row} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/Chip',
  component: Chip,
  args: {children: 'Python'},
  argTypes: {children: {control: 'text'}},
  parameters: {controls: {include: ['children']}},
  render: args => (
    <Row>
      <span>orbits</span>
      <Chip {...args} />
      <span>launches</span>
      <Chip>number</Chip>
    </Row>
  )
} satisfies Meta<typeof Chip>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
