import type {Meta, StoryObj} from '@storybook/react-vite';

import {BrandMark} from '#/BrandMark.tsx';
import {Row} from '#/storybook.fixture.tsx';

/*
 * Constants.
 */

const meta = {
  title: 'UI/BrandMark',
  component: BrandMark,
  args: {size: 28},
  parameters: {controls: {include: ['size']}},
  render: args => (
    <Row>
      <BrandMark {...args} />
      <BrandMark size={64} />
    </Row>
  )
} satisfies Meta<typeof BrandMark>;

export default meta;

type Story = StoryObj<typeof meta>;

/** The mark at navigation and title sizes. */
export const Default: Story = {};
