import type {Meta, StoryObj} from '@storybook/react-vite';

import {Row} from '#/storybook.fixture.tsx';
import {Wordmark} from '#/Wordmark.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/Wordmark',
  component: Wordmark,
  args: {size: 'compact'},
  parameters: {controls: {include: ['size']}},
  render: args => (
    <Row>
      <Wordmark {...args} />
    </Row>
  )
} satisfies Meta<typeof Wordmark>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Compact: Story = {};
export const Title: Story = {args: {size: 'title'}};
export const Notice: Story = {args: {size: 'notice'}};
