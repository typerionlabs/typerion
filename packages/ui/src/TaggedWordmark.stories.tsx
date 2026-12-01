import type {Meta, StoryObj} from '@storybook/react-vite';

import {Row} from '#/storybook.fixture.tsx';
import {TaggedWordmark} from '#/TaggedWordmark.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/TaggedWordmark',
  component: TaggedWordmark,
  args: {tag: '.ai'},
  parameters: {controls: {include: ['tag']}},
  render: args => (
    <Row>
      <TaggedWordmark {...args} />
    </Row>
  )
} satisfies Meta<typeof TaggedWordmark>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Tagged: Story = {};
